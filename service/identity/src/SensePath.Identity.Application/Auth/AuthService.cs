using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Auth;

/// <summary>
/// Registration with email confirmation, login, and refresh-token rotation with reuse detection.
/// Tokens are issued only to accounts whose email is confirmed.
/// </summary>
public sealed partial class AuthService(
    IUserAccounts users,
    IAccessTokenIssuer accessTokens,
    IRefreshTokenSecrets secrets,
    IRefreshTokenRepository refreshTokens,
    IEmailSender email,
    IUnitOfWork unitOfWork,
    IIdentityEvents events,
    TimeProvider clock,
    IOptions<AuthOptions> options,
    ILogger<AuthService> logger)
{
    private readonly AuthOptions _options = options.Value;

    /// <summary>
    /// Creates the account and records <c>UserRegistered</c> in one transaction, then sends the
    /// confirmation letter. No tokens until the email is confirmed.
    /// </summary>
    public async Task<RegistrationResult> RegisterAsync(NewUser newUser, CancellationToken cancellationToken)
    {
        RegistrationResult registration;
        await using (var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken))
        {
            var role = _options.AdminEmails.Contains(newUser.Email.Trim(), StringComparer.OrdinalIgnoreCase) ? Roles.Admin : Roles.User;
            registration = await users.RegisterAsync(newUser, role, cancellationToken);
            if (!registration.Succeeded)
            {
                return registration;
            }

            events.UserRegistered(registration.Account!);
            await unitOfWork.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }

        await SendConfirmationAsync(registration.Account!, cancellationToken);
        return registration;
    }

    public async Task<AuthResult> LoginAsync(string email, string password, CancellationToken cancellationToken)
    {
        var account = await users.FindByCredentialsAsync(email, password, cancellationToken);
        if (account is null)
        {
            return AuthResult.Failure(AuthError.InvalidCredentials);
        }

        // Checked only after the password, so this answer never reveals anything to a stranger.
        return account.EmailConfirmed
            ? await IssueNewFamilyAsync(account, cancellationToken)
            : AuthResult.Failure(AuthError.EmailNotConfirmed);
    }

    /// <summary>Handles the link from the letter. A confirmed account is signed in at once.</summary>
    public async Task<AuthResult> ConfirmEmailAsync(Guid userId, string token, CancellationToken cancellationToken)
    {
        var account = await users.ConfirmEmailAsync(userId, token, cancellationToken);
        return account is null
            ? AuthResult.Failure(AuthError.InvalidConfirmationToken)
            : await IssueNewFamilyAsync(account, cancellationToken);
    }

    /// <summary>Sends a new letter if the account exists and is unconfirmed. The caller always gets the same answer.</summary>
    public async Task ResendConfirmationAsync(string email, CancellationToken cancellationToken)
    {
        var account = await users.FindByEmailAsync(email, cancellationToken);
        if (account is { EmailConfirmed: false })
        {
            await SendConfirmationAsync(account, cancellationToken);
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
            await RevokeFamilyAsync(current.FamilyId, now, cancellationToken);
            return AuthResult.Failure(AuthError.RefreshTokenReused);
        }

        if (!current.IsActive(now))
        {
            return AuthResult.Failure(AuthError.InvalidRefreshToken);
        }

        var account = await users.FindByIdAsync(current.UserId, cancellationToken);
        if (account is null)
        {
            await RevokeFamilyAsync(current.FamilyId, now, cancellationToken);
            return AuthResult.Failure(AuthError.InvalidRefreshToken);
        }

        var secret = secrets.Generate();
        var successor = current.Rotate(secret.Hash, now, _options.RefreshTokenLifetime);
        await refreshTokens.AddAsync(successor, cancellationToken);
        await refreshTokens.SaveChangesAsync(cancellationToken);

        return AuthResult.Success(CreatePair(account, secret.Value, successor));
    }

    public async Task LogoutAsync(string refreshToken, CancellationToken cancellationToken)
    {
        var current = await refreshTokens.FindByHashAsync(secrets.Hash(refreshToken), cancellationToken);
        if (current is not null)
        {
            await RevokeFamilyAsync(current.FamilyId, clock.GetUtcNow(), cancellationToken);
        }
    }

    private async Task SendConfirmationAsync(UserAccount account, CancellationToken cancellationToken)
    {
        var token = await users.CreateEmailConfirmationTokenAsync(account.Id, cancellationToken);
        var link = new UriBuilder(_options.ConfirmEmailUrl)
        {
            Query = $"userId={account.Id}&token={Uri.EscapeDataString(token)}",
        }.Uri;

        try
        {
            await email.SendAsync(ConfirmationLetter.Create(account, link), cancellationToken);
        }
#pragma warning disable CA1031 // The account already exists; the person can ask for the letter again.
        catch (Exception ex)
#pragma warning restore CA1031
        {
            LogLetterFailed(logger, ex, account.Id);
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Could not send the confirmation letter to user {UserId}")]
    private static partial void LogLetterFailed(ILogger logger, Exception exception, Guid userId);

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

    private async Task RevokeFamilyAsync(Guid familyId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        foreach (var token in await refreshTokens.GetFamilyAsync(familyId, cancellationToken))
        {
            token.Revoke(now);
        }

        await refreshTokens.SaveChangesAsync(cancellationToken);
    }
}
