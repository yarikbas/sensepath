using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Auth;

/// <summary>
/// Registration, passwords set through a link in a letter, login, and refresh-token rotation with reuse detection.
/// Nobody can choose a password for an address they do not read mail at.
/// </summary>
public sealed partial class AuthService(
    IUserAccounts users,
    IAccessTokenIssuer accessTokens,
    IRefreshTokenSecrets secrets,
    IRefreshTokenRepository refreshTokens,
    IEmailSender email,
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
    /// link that sets the password. An address that is already taken gets the same answer and its owner a letter.
    /// </summary>
    public async Task<AccountResult> RegisterAsync(NewUser newUser, CancellationToken cancellationToken)
    {
        AccountResult registration;
        await using (var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken))
        {
            var chosen = newUser.Roles ?? [];
            string[] roles = _options.AdminEmails.Contains(newUser.Email.Trim(), StringComparer.OrdinalIgnoreCase) ? [Roles.Admin, .. chosen]
                : chosen.Count > 0 ? [.. chosen]
                : [Roles.User];
            registration = await users.RegisterAsync(newUser, roles, cancellationToken);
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

        if (registration.Succeeded)
        {
            await SendLinkAsync(registration.Account!, cancellationToken);
        }

        return registration;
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
    /// The page behind the link in a letter, for a new account and for a forgotten password alike.
    /// Ends every older session and signs the person in.
    /// </summary>
    public async Task<AuthResult> SetPasswordAsync(Guid userId, string token, string password, CancellationToken cancellationToken)
    {
        if (await users.FindByIdAsync(userId, cancellationToken) is { Blocked: true })
        {
            return AuthResult.Failure(AuthError.InvalidLink);
        }

        var result = await users.SetPasswordAsync(userId, token, password, cancellationToken);
        if (!result.Succeeded)
        {
            return result.Errors.Count == 0
                ? AuthResult.Failure(AuthError.InvalidLink)
                : AuthResult.Failure(AuthError.PasswordRejected, [.. result.Errors]);
        }

        await refreshTokens.RevokeAllAsync(userId, clock.GetUtcNow(), cancellationToken);
        return await IssueNewFamilyAsync(result.Account!, cancellationToken);
    }

    /// <summary>Sends a letter with a new link if the account exists. The caller always gets the same answer.</summary>
    public async Task SendLinkAsync(string email, CancellationToken cancellationToken)
    {
        if (await users.FindByEmailAsync(email, cancellationToken) is { } account)
        {
            await SendLinkAsync(account, cancellationToken);
        }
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
    /// Deletes the account and tells every service to delete the person's data. Asks for the password again, so a
    /// session left open on somebody's computer is not enough. An admin gives the role to someone else first, so the
    /// site is never left without one.
    /// </summary>
    public async Task<AuthError> DeleteAccountAsync(Guid userId, string password, CancellationToken cancellationToken)
    {
        if (await users.FindByIdAsync(userId, cancellationToken) is not { } account)
        {
            return AuthError.AccountNotFound;
        }

        if (account.Roles.Contains(Roles.Admin))
        {
            return AuthError.OwnAdminRole;
        }

        if (await users.FindByCredentialsAsync(account.Email, password, cancellationToken) is null)
        {
            return AuthError.InvalidCredentials;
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

        var now = clock.GetUtcNow();
        if (!await users.SetBlockedAsync(userId, now, cancellationToken))
        {
            return AuthError.AccountNotFound;
        }

        await refreshTokens.RevokeAllAsync(userId, now, cancellationToken);
        return AuthError.None;
    }

    public async Task<AuthError> UnblockAsync(Guid userId, CancellationToken cancellationToken) =>
        await users.SetBlockedAsync(userId, null, cancellationToken) ? AuthError.None : AuthError.AccountNotFound;

    private async Task SendLinkAsync(UserAccount account, CancellationToken cancellationToken)
    {
        if (account.Blocked)
        {
            return;
        }

        if (!letterQuota.TryTake(account.Id))
        {
            LogTooManyLetters(logger, account.Id);
            return;
        }

        var token = await users.CreatePasswordTokenAsync(account.Id, cancellationToken);
        var link = new UriBuilder(_options.SetPasswordUrl)
        {
            Query = $"userId={account.Id}&token={Uri.EscapeDataString(token)}",
        }.Uri;
        await email.SendAsync(PasswordLetter.Create(account, link), cancellationToken);
    }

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
