using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Auth;

/// <summary>
/// Registration and sign-in require a password followed by a single-use letter.
/// Every letter says what it is for, and its words work for nothing else.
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
    ILoginAttempts attempts,
    IUnitOfWork unitOfWork,
    IIdentityEvents events,
    TimeProvider clock,
    IOptions<AuthOptions> options,
    ILogger<AuthService> logger)
{
    private readonly AuthOptions _options = options.Value;

    /// <summary>
    /// Creates the account and records <c>UserRegistered</c> in one transaction, then sends the letter with the
    /// spoken password. An address that is already taken gets the same answer and its owner the same letter: its words
    /// finish this registration too, so a lost or late letter is replaced by registering again.
    /// </summary>
    public async Task<RegistrationResult> RegisterAsync(NewUser newUser, CancellationToken cancellationToken)
    {
        // Checked first: an address that is taken must not hide a weak password, or the answer tells it is taken.
        var broken = await users.BrokenPasswordRulesAsync(newUser.Password, cancellationToken);
        if (broken.Count > 0)
        {
            return new RegistrationResult(Guid.Empty, broken);
        }

        if (!letterQuota.TryTakeForAddress(newUser.Email))
        {
            return new RegistrationResult(Guid.Empty, [], LetterLimit: true);
        }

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

        var owner = registration.Account ?? await users.FindByEmailAsync(newUser.Email, cancellationToken);
        if (owner is null)
        {
            return new RegistrationResult(Guid.Empty, registration.Errors);
        }

        // Nobody has read a letter at this address yet, so the last one who typed it is asked in their own language.
        var addressee = owner.EmailConfirmed ? owner : owner with { DisplayName = newUser.DisplayName, PreferredLanguage = newUser.PreferredLanguage };
        // Anybody can register any address, so these letters come out of the share for strangers.
        var receiver = Receiver(addressee, LetterPurpose.Password);
        var typed = new TypedRegistration(codes.HashPassword(newUser.Password), newUser.DisplayName, newUser.PreferredLanguage);
        return new RegistrationResult(await DeliverCodeAsync(receiver, LetterPurpose.SignIn, typed, cancellationToken), []);
    }

    /// <param name="email">The address that was typed.</param>
    /// <param name="password">The password that was typed.</param>
    /// <param name="place">Where the request comes from; wrong passwords are counted for each place.</param>
    /// <param name="cancellationToken">Stops the work when the request ends.</param>
    public async Task<LoginResult> LoginAsync(string email, string password, string place, CancellationToken cancellationToken)
    {
        if (!attempts.TryStart(email, place))
        {
            return new LoginResult(Guid.Empty, AuthError.TooManyAttempts);
        }

        if (await users.FindByCredentialsAsync(email, password, cancellationToken) is not { } account)
        {
            return new LoginResult(Guid.Empty, AuthError.InvalidCredentials);
        }

        attempts.Succeeded(email, place);
        return account.Blocked ? new LoginResult(Guid.Empty, AuthError.AccountBlocked)
            : !letterQuota.TryTake(account.Id, LetterPurpose.SignIn) ? new LoginResult(Guid.Empty, AuthError.LetterLimit)
            : new LoginResult(await DeliverCodeAsync(account, LetterPurpose.SignIn, null, cancellationToken));
    }

    /// <summary>
    /// A new letter instead of the one that did not come, without asking for the password again. The old words work
    /// until the new letter is on its way.
    /// </summary>
    public async Task<LoginResult> ResendLoginAsync(Guid codeId, CancellationToken cancellationToken)
    {
        if (await codes.FindSignInAsync(codeId, cancellationToken) is not { } letter
            || await users.FindByIdAsync(letter.UserId, cancellationToken) is not { Blocked: false } account)
        {
            return new LoginResult(Guid.Empty, AuthError.InvalidCode);
        }

        // A letter of a registration may have been asked for by a stranger; after a login the password was right.
        var share = letter.Registration is null ? LetterPurpose.SignIn : LetterPurpose.Password;
        if (!letterQuota.TryTake(account.Id, share))
        {
            return new LoginResult(Guid.Empty, AuthError.LetterLimit);
        }

        var receiver = account.EmailConfirmed ? account : account with { PreferredLanguage = letter.Registration?.PreferredLanguage ?? account.PreferredLanguage };
        var next = await DeliverCodeAsync(receiver, LetterPurpose.SignIn, letter.Registration, cancellationToken);
        await codes.RetireAsync(codeId, cancellationToken);
        return new LoginResult(next);
    }

    /// <summary>
    /// Sends a letter for a new password if the account exists. The caller always gets the same answer: the id
    /// that the browser shows together with the words.
    /// </summary>
    public async Task<LoginResult> SendCodeAsync(string email, CancellationToken cancellationToken)
    {
        if (!letterQuota.TryTakeForAddress(email))
        {
            return new LoginResult(Guid.Empty, AuthError.LetterLimit);
        }

        var receiver = Receiver(await users.FindByEmailAsync(email, cancellationToken), LetterPurpose.Password);
        return new LoginResult(await DeliverCodeAsync(receiver, LetterPurpose.Password, null, cancellationToken));
    }

    /// <summary>Sends the signed-in person the letter whose words delete the account.</summary>
    public async Task<LoginResult> SendDeletionCodeAsync(Guid userId, CancellationToken cancellationToken) =>
        await users.FindByIdAsync(userId, cancellationToken) switch
        {
            null => new LoginResult(Guid.Empty, AuthError.AccountNotFound),
            { Blocked: true } => new LoginResult(Guid.Empty, AuthError.AccountBlocked),
            var account when !letterQuota.TryTake(userId, LetterPurpose.Deletion) => new LoginResult(Guid.Empty, AuthError.LetterLimit),
            var account => new LoginResult(await DeliverCodeAsync(account, LetterPurpose.Deletion, null, cancellationToken)),
        };

    /// <summary>The person has said the words of the letter in the browser that asked for them: this device is signed in.</summary>
    public async Task<AuthResult> ConfirmAsync(Guid codeId, string code, CancellationToken cancellationToken)
    {
        await using var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken);
        var result = AuthResult.Failure(AuthError.InvalidCode);
        if (await TakeCodeAsync(codeId, code, LetterPurpose.SignIn, cancellationToken) is var (owner, registration))
        {
            if (registration is not null)
            {
                // Whoever was in before did not prove that the mailbox is theirs, or has just been replaced.
                await refreshTokens.RevokeAllAsync(owner.Id, clock.GetUtcNow(), cancellationToken);
            }

            var account = registration is null
                ? await users.ConfirmEmailAsync(owner.Id, cancellationToken)
                : await users.AcceptRegistrationAsync(owner.Id, registration, cancellationToken);
            if (account is not null)
            {
                result = await IssueNewFamilyAsync(account, cancellationToken);
                if (registration is not null)
                {
                    // The password is new: wrong tries of the old one do not count any more.
                    attempts.Forget(account.Email);
                }
            }
        }

        // Also after wrong words: the try must stay counted.
        await transaction.CommitAsync(cancellationToken);
        return result;
    }

    /// <summary>
    /// Replaces a forgotten password and ends every older session. A fresh login is required. A weak password does not
    /// use up the code, and neither does a failure to save.
    /// </summary>
    public async Task<PasswordResult> SetPasswordAsync(Guid codeId, string code, string password, CancellationToken cancellationToken)
    {
        var broken = await users.BrokenPasswordRulesAsync(password, cancellationToken);
        if (broken.Count > 0)
        {
            return new PasswordResult(AuthError.PasswordRejected, broken);
        }

        await using var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken);
        if (await TakeCodeAsync(codeId, code, LetterPurpose.Password, cancellationToken) is not var (owner, _)
            || await users.SetPasswordAsync(owner.Id, password, cancellationToken) is null)
        {
            // The try must stay counted.
            await transaction.CommitAsync(cancellationToken);
            return new PasswordResult(AuthError.InvalidCode, []);
        }

        await refreshTokens.RevokeAllAsync(owner.Id, clock.GetUtcNow(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        attempts.Forget(owner.Email);
        return new PasswordResult(AuthError.None, []);
    }

    public async Task<AuthResult> RefreshAsync(string refreshToken, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var current = await refreshTokens.FindByHashAsync(secrets.Hash(refreshToken), cancellationToken);
        if (current is null)
        {
            return AuthResult.Failure(AuthError.InvalidRefreshToken);
        }

        var successor = await RecentSuccessorAsync(current, now, cancellationToken);
        var unused = successor?.IsActive(now) == true ? successor : null;
        if (current.IsRevoked && unused is null)
        {
            if (successor is { IsRevoked: true, ReplacedById: null }
                && await refreshTokens.IsFamilyActiveAsync(current.FamilyId, now, cancellationToken))
            {
                // Nobody has used the successor, yet the session goes on without it: between the two reads another
                // request with the same token has put a newer one in its place.
                return AuthResult.Failure(AuthError.RefreshInProgress);
            }

            // A rotated or revoked token was presented again: assume theft and end the whole session family.
            await refreshTokens.RevokeFamilyAsync(current.FamilyId, now, cancellationToken);
            return AuthResult.Failure(AuthError.RefreshTokenReused);
        }

        if (unused is null && !current.IsActive(now))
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
        var next = unused is null
            ? current.Rotate(secret.Hash, now, _options.RefreshTokenLifetime)
            : current.RotateAgain(unused, secret.Hash, now, _options.RefreshTokenLifetime);
        await refreshTokens.AddAsync(next, cancellationToken);
        if (!await refreshTokens.TrySaveRotationAsync(cancellationToken))
        {
            // Two tabs used the same token at the same moment: only the first one gets a new pair.
            return AuthResult.Failure(AuthError.RefreshInProgress);
        }

        return AuthResult.Success(CreatePair(account, secret.Value, next));
    }

    /// <summary>The token given for a used one, when it was given just now. While nobody has used it, that answer was lost.</summary>
    private async Task<RefreshToken?> RecentSuccessorAsync(RefreshToken used, DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (used is not { RevokedAt: { } usedAt, ReplacedById: { } successorId } || now - usedAt > _options.LostAnswerGrace)
        {
            return null;
        }

        return await refreshTokens.FindByIdAsync(successorId, cancellationToken);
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

        await using var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken);
        if ((await TakeCodeAsync(codeId, code, LetterPurpose.Deletion, cancellationToken))?.Account.Id != userId)
        {
            // The try must stay counted.
            await transaction.CommitAsync(cancellationToken);
            return AuthError.InvalidCode;
        }

        await users.DeleteAsync(userId, cancellationToken);
        events.UserDeleted(userId);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return AuthError.None;
    }

    /// <summary>
    /// Keeps a person out: no sign-in, no letters, and every session ends once its access token expires. The own
    /// account is refused, and so is a caller who is not an admin any more, so the site is never left without an admin. Nothing is deleted, and
    /// <see cref="UnblockAsync"/> takes it back.
    /// </summary>
    public async Task<AuthError> BlockAsync(Guid callerId, Guid userId, CancellationToken cancellationToken)
    {
        if (callerId == userId)
        {
            return AuthError.OwnAccount;
        }

        await using var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken);
        if (!await users.LockAsAdminAsync(callerId, cancellationToken))
        {
            return AuthError.NotAdmin;
        }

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
        if (!await users.LockAsAdminAsync(callerId, cancellationToken))
        {
            return AuthError.NotAdmin;
        }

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

    /// <summary>Who really gets the letter: nobody when there is no such account, it is blocked or has had its share.</summary>
    private UserAccount? Receiver(UserAccount? account, LetterPurpose share)
    {
        if (account is not { Blocked: false })
        {
            return null;
        }

        if (letterQuota.TryTake(account.Id, share))
        {
            return account;
        }

        LogTooManyLetters(logger, account.Id);
        return null;
    }

    private async Task<Guid> DeliverCodeAsync(UserAccount? receiver, LetterPurpose purpose, TypedRegistration? registration, CancellationToken cancellationToken)
    {
        var words = SpokenCode.Generate(receiver?.PreferredLanguage ?? "uk");
        var id = await codes.KeepAsync(receiver?.Id, SpokenCode.Normalize(string.Join(' ', words)), purpose, registration, cancellationToken);
        if (receiver is not null)
        {
            var sound = voice.SayPassword(receiver.PreferredLanguage, words);
            var letter = CodeLetter.Create(receiver, words, sound, _options.CodeLifetime, purpose, isRegistration: registration is not null);
            await email.SendAsync(letter, cancellationToken);
        }

        return id;
    }

    /// <summary>Whose code it was; null when the words are wrong or old, or the person was blocked meanwhile.</summary>
    private async Task<TakenLetter?> TakeCodeAsync(Guid codeId, string code, LetterPurpose purpose, CancellationToken cancellationToken) =>
        await codes.TakeAsync(codeId, SpokenCode.Normalize(code), purpose, cancellationToken) is { } letter
        && await users.FindByIdAsync(letter.UserId, cancellationToken) is { Blocked: false } account
            ? new TakenLetter(account, letter.Registration)
            : null;

    private sealed record TakenLetter(UserAccount Account, TypedRegistration? Registration);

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
