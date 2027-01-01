using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Abstractions;

public sealed record AccessToken(string Value, DateTimeOffset ExpiresAt);

public interface IAccessTokenIssuer
{
    AccessToken Issue(UserAccount user);
}

public sealed record GeneratedSecret(string Value, string Hash);

/// <summary>Creates opaque refresh token values and their storage hashes.</summary>
public interface IRefreshTokenSecrets
{
    GeneratedSecret Generate();

    string Hash(string value);
}

public interface IRefreshTokenRepository
{
    Task AddAsync(RefreshToken token, CancellationToken cancellationToken);

    Task<RefreshToken?> FindByHashAsync(string tokenHash, CancellationToken cancellationToken);

    Task<RefreshToken?> FindByIdAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>The session of this login goes on: one of its tokens can still be used.</summary>
    Task<bool> IsFamilyActiveAsync(Guid familyId, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>Ends every session token that descends from the same login. Takes effect at once.</summary>
    Task RevokeFamilyAsync(Guid familyId, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>Ends every session of the person. Takes effect at once.</summary>
    Task RevokeAllAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken);

    Task SaveChangesAsync(CancellationToken cancellationToken);

    /// <summary>Saves a rotation; false when another request has used or revoked the same token first.</summary>
    Task<bool> TrySaveRotationAsync(CancellationToken cancellationToken);
}
