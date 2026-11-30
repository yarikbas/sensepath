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

    Task<IReadOnlyList<RefreshToken>> GetFamilyAsync(Guid familyId, CancellationToken cancellationToken);

    Task SaveChangesAsync(CancellationToken cancellationToken);
}
