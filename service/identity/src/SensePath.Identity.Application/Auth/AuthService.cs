using Microsoft.Extensions.Options;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Auth;

/// <summary>Registration, login and refresh-token rotation with reuse detection.</summary>
public sealed class AuthService(
    IUserAccounts users,
    IAccessTokenIssuer accessTokens,
    IRefreshTokenSecrets secrets,
    IRefreshTokenRepository refreshTokens,
    TimeProvider clock,
    IOptions<AuthOptions> options)
{
    private readonly AuthOptions _options = options.Value;

    public async Task<AuthResult> RegisterAsync(NewUser newUser, CancellationToken cancellationToken)
    {
        var registration = await users.RegisterAsync(newUser, Roles.User, cancellationToken);
        if (!registration.Succeeded)
        {
            return AuthResult.Failure(AuthError.RegistrationFailed, [.. registration.Errors]);
        }

        return await IssueNewFamilyAsync(registration.Account!, cancellationToken);
    }

    public async Task<AuthResult> LoginAsync(string email, string password, CancellationToken cancellationToken)
    {
        var account = await users.FindByCredentialsAsync(email, password, cancellationToken);
        return account is null
            ? AuthResult.Failure(AuthError.InvalidCredentials)
            : await IssueNewFamilyAsync(account, cancellationToken);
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
