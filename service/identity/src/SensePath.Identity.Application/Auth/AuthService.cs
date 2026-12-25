using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Auth;

/// <summary>
/// Registration, sign-in with the spoken password of a letter, optional ordinary passwords, and refresh-token rotation
/// with reuse detection. Nobody gets into an account, or chooses its password, without reading its mail.
/// </summary>
public sealed partial class AuthService(
    IUserAccounts users,
    IAccessTokenIssuer accessTokens,
    IRefreshTokenSecrets secrets,
    IRefreshTokenRepository refreshTokens,
    ISignInCodes codes,
    IEmailSender email,
    IRecordedVoice voice,
    ILetterQuota letterQuota,
    IUnitOfWork unitOfWork,
    IIdentityEvents events,
    TimeProvider clock,
    IOptions<AuthOptions> options,
    ILogger<AuthService> logger)
{
    private readonly AuthOptions _options = options.Value;

    /// <summary>
    /// Creates the account and records <c>UserRegistered</c> in one transaction, then sends the letter with the
    /// spoken password. An address that is already taken gets the same answer and its owner a letter.
    /// </summary>
    public async Task<RegistrationResult> RegisterAsync(NewUser newUser, CancellationToken cancellationToken)
    {
        AccountResult registration;
        await using (var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken))
        {
            var role = _options.AdminEmails.Contains(newUser.Email.Trim(), StringComparer.OrdinalIgnoreCase) ? Roles.Admin : Roles.User;
            registration = await users.RegisterAsync(newUser, role, cancellationToken);
            if (registration.Succeeded)
            {
                events.UserRegistered(registration.Account!);
                await unitOfWork.SaveChangesAsync(cancellationToken);
                await transaction.CommitAsync(cancellationToken);
            }
        }

        if (!registration.Succeeded && await users.FindByEmailAsync(newUser.Email, cancellationToken) is { } owner)
        {
            registration = AccountResult.Success(owner);
        }

        return registration.Succeeded
            ? new RegistrationResult(await SendCodeAsync(registration.Account, cancellationToken), [])
            : new RegistrationResult(Guid.Empty, registration.Errors);
    }

    public async Task<AuthResult> LoginAsync(string email, string password, CancellationToken cancellationToken)
    {
        return await users.FindByCredentialsAsync(email, password, cancellationToken) switch
        {
            // Said only to somebody who knows the password, so nobody can probe for blocked addresses.
            { Blocked: true } => AuthResult.Failure(AuthError.AccountBlocked),
            { EmailConfirmed: true } account => await IssueNewFamilyAsync(account, cancellationToken),
            _ => AuthResult.Failure(AuthError.InvalidCredentials),
        };
    }

    /// <summary>
    /// Sends a letter with a new spoken password if the account exists. The caller always gets the same answer: the id
    /// that the browser shows together with the words.
    /// </summary>
    public async Task<Guid> SendCodeAsync(string email, CancellationToken cancellationToken) =>
        await SendCodeAsync(await users.FindByEmailAsync(email, cancellationToken), cancellationToken);

    /// <summary>The person has said the words of the letter in the browser that asked for them: this device is signed in.</summary>
    public async Task<AuthResult> ConfirmAsync(Guid codeId, string code, CancellationToken cancellationToken) =>
        await TakeCodeAsync(codeId, code, cancellationToken) is { } owner
        && await users.ConfirmEmailAsync(owner.Id, cancellationToken) is { } account
            ? await IssueNewFamilyAsync(account, cancellationToken)
            : AuthResult.Failure(AuthError.InvalidCode);

    /// <summary>
    /// Sets an ordinary password, for a new account and for a forgotten password alike.
    /// Ends every older session and signs the person in. A weak password does not use up the code.
    /// </summary>
    public async Task<AuthResult> SetPasswordAsync(Guid codeId, string code, string password, CancellationToken cancellationToken)
    {
        var broken = await users.BrokenPasswordRulesAsync(password, cancellationToken);
        if (broken.Count > 0)
        {
            return AuthResult.Failure(AuthError.PasswordRejected, [.. broken]);
        }

        if (await TakeCodeAsync(codeId, code, cancellationToken) is not { } owner
            || await users.SetPasswordAsync(owner.Id, password, cancellationToken) is not { } account)
        {
            return AuthResult.Failure(AuthError.InvalidCode);
        }

        await refreshTokens.RevokeAllAsync(account.Id, clock.GetUtcNow(), cancellationToken);
        return await IssueNewFamilyAsync(account, cancellationToken);
    }

    public async Task<AuthResult> RefreshAsync(string refreshToken, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var current = await refreshTokens.FindByHashAsync(secrets.Hash(refreshToken), cancellationToken);
        if (current is null)
        {
            return AuthResult.Failure(AuthError.InvalidRefreshToken);
        }

        if (current.IsRevoked)
        {
            // A rotated or revoked token was presented again: assume theft and end the whole session family.
            await refreshTokens.RevokeFamilyAsync(current.FamilyId, now, cancellationToken);
            return AuthResult.Failure(AuthError.RefreshTokenReused);
        }

        if (!current.IsActive(now))
        {
            return AuthResult.Failure(AuthError.InvalidRefreshToken);
        }

        var account = await users.FindByIdAsync(current.UserId, cancellationToken);
        if (account is not { Blocked: false })
        {
            await refreshTokens.RevokeFamilyAsync(current.FamilyId, now, cancellationToken);
            return AuthResult.Failure(AuthError.InvalidRefreshToken);
        }

        var secret = secrets.Generate();
        var successor = current.Rotate(secret.Hash, now, _options.RefreshTokenLifetime);
        await refreshTokens.AddAsync(successor, cancellationToken);
        if (!await refreshTokens.TrySaveRotationAsync(cancellationToken))
        {
            // Two tabs used the same token at the same moment: only the first one gets a new pair.
            return AuthResult.Failure(AuthError.RefreshInProgress);
        }

        return AuthResult.Success(CreatePair(account, secret.Value, successor));
    }

    public async Task LogoutAsync(string refreshToken, CancellationToken cancellationToken)
    {
        var current = await refreshTokens.FindByHashAsync(secrets.Hash(refreshToken), cancellationToken);
        if (current is not null)
        {
            await refreshTokens.RevokeFamilyAsync(current.FamilyId, clock.GetUtcNow(), cancellationToken);
        }
    }

    /// <summary>
    /// Deletes the account and tells every service to delete the person's data. Asks for the words of a new letter, so a
    /// session left open on somebody's computer is not enough. An admin gives the role to someone else first, so the
    /// site is never left without one.
    /// </summary>
    public async Task<AuthError> DeleteAccountAsync(Guid userId, Guid codeId, string code, CancellationToken cancellationToken)
    {
        if (await users.FindByIdAsync(userId, cancellationToken) is not { } account)
        {
            return AuthError.AccountNotFound;
        }

        if (account.Roles.Contains(Roles.Admin))
        {
            return AuthError.OwnAdminRole;
        }

        if ((await TakeCodeAsync(codeId, code, cancellationToken))?.Id != userId)
        {
            return AuthError.InvalidCode;
        }

        await using var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken);
        await users.DeleteAsync(userId, cancellationToken);
        events.UserDeleted(userId);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return AuthError.None;
    }

    /// <summary>
    /// Keeps a person out: no sign-in, no letters, and every session ends once its access token expires. The own
    /// account is refused, so the site is never left without an admin. Nothing is deleted, and
    /// <see cref="UnblockAsync"/> takes it back.
    /// </summary>
    public async Task<AuthError> BlockAsync(Guid callerId, Guid userId, CancellationToken cancellationToken)
    {
        if (callerId == userId)
        {
            return AuthError.OwnAccount;
        }

        await using var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken);
        // Lock the row first, then read the clock: an overlapping unblock is serialized behind this lock, so the
        // timestamps order the two transitions the way they commit. Reading the clock before the lock let a block
        // that waited for the lock stamp a time older than the unblock that had committed meanwhile, after which
        // every downstream service discarded the block as stale and the owner's device and computer keys lived on.
        if (!await users.LockForTransitionAsync(userId, cancellationToken))
        {
            return AuthError.AccountNotFound;
        }

        var now = clock.GetUtcNow();
        await users.SetBlockedAsync(userId, now, cancellationToken);
        await refreshTokens.RevokeAllAsync(userId, now, cancellationToken);
        // Tell services that hold the person's long-lived credentials (devices, training computers) to stop.
        events.UserBlocked(userId, now);
        await users.RecordAsync(callerId, "blocked", userId, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return AuthError.None;
    }

    public async Task<AuthError> UnblockAsync(Guid callerId, Guid userId, CancellationToken cancellationToken)
    {
        await using var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken);
        // Same ordering as BlockAsync: lock, then read the clock, so a block and an unblock that race order by
        // commit instead of by whichever happened to read the clock first.
        if (!await users.LockForTransitionAsync(userId, cancellationToken))
        {
            return AuthError.AccountNotFound;
        }

        var now = clock.GetUtcNow();
        await users.SetBlockedAsync(userId, null, cancellationToken);
        events.UserUnblocked(userId, now);
        await users.RecordAsync(callerId, "unblocked", userId, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return AuthError.None;
    }

    private async Task<Guid> SendCodeAsync(UserAccount? account, CancellationToken cancellationToken)
    {
        var receiver = account is { Blocked: false } ? account : null;
        if (receiver is not null && !letterQuota.TryTake(receiver.Id))
        {
            LogTooManyLetters(logger, receiver.Id);
            receiver = null;
        }

        var words = SpokenCode.Generate(account?.PreferredLanguage ?? "uk");
        var id = await codes.KeepAsync(receiver?.Id, SpokenCode.Normalize(string.Join(' ', words)), cancellationToken);
        if (receiver is not null)
        {
            var sound = voice.SayPassword(receiver.PreferredLanguage, words);
            await email.SendAsync(CodeLetter.Create(receiver, words, sound, _options.CodeLifetime), cancellationToken);
        }

        return id;
    }

    /// <summary>Whose code it was; null when the words are wrong or old, or the person was blocked meanwhile.</summary>
    private async Task<UserAccount?> TakeCodeAsync(Guid codeId, string code, CancellationToken cancellationToken) =>
        await codes.TakeAsync(codeId, SpokenCode.Normalize(code), cancellationToken) is { } userId
        && await users.FindByIdAsync(userId, cancellationToken) is { Blocked: false } account
            ? account
            : null;

    [LoggerMessage(Level = LogLevel.Warning, Message = "User {UserId} has received too many letters; this one is not sent")]
    private static partial void LogTooManyLetters(ILogger logger, Guid userId);

    private async Task<AuthResult> IssueNewFamilyAsync(UserAccount account, CancellationToken cancellationToken)
    {
        var secret = secrets.Generate();
        var token = RefreshToken.Issue(account.Id, secret.Hash, clock.GetUtcNow(), _options.RefreshTokenLifetime);
        await refreshTokens.AddAsync(token, cancellationToken);
        await refreshTokens.SaveChangesAsync(cancellationToken);
        return AuthResult.Success(CreatePair(account, secret.Value, token));
    }

    private TokenPair CreatePair(UserAccount account, string refreshValue, RefreshToken refresh)
    {
        var access = accessTokens.Issue(account);
        return new TokenPair(access.Value, access.ExpiresAt, refreshValue, refresh.ExpiresAt);
    }
}
