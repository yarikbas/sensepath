namespace SensePath.Identity.Domain;

/// <summary>
/// A long-lived credential exchanged for new access tokens. Tokens rotate on every use;
/// all tokens descending from one login share a <see cref="FamilyId"/> so that reuse of an
/// already rotated token can revoke the whole family.
/// Only a hash of the secret value is stored.
/// </summary>
public sealed class RefreshToken
{
    private RefreshToken()
    {
    }

    public Guid Id { get; private set; }

    public Guid UserId { get; private set; }

    public Guid FamilyId { get; private set; }

    public string TokenHash { get; private set; } = string.Empty;

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset ExpiresAt { get; private set; }

    public DateTimeOffset? RevokedAt { get; private set; }

    public Guid? ReplacedById { get; private set; }

    public static RefreshToken Issue(Guid userId, string tokenHash, DateTimeOffset now, TimeSpan lifetime) =>
        Create(userId, Guid.NewGuid(), tokenHash, now, lifetime);

    public bool IsActive(DateTimeOffset now) => RevokedAt is null && now < ExpiresAt;

    public bool IsRevoked => RevokedAt is not null;

    public RefreshToken Rotate(string newTokenHash, DateTimeOffset now, TimeSpan lifetime)
    {
        if (!IsActive(now))
        {
            throw new InvalidOperationException("Only an active refresh token can be rotated.");
        }

        var successor = Create(UserId, FamilyId, newTokenHash, now, lifetime);
        RevokedAt = now;
        ReplacedById = successor.Id;
        return successor;
    }

    /// <summary>
    /// The answer with the successor was lost on the way (a page reloaded over a slow connection), so this token, already
    /// used, gets another successor. Only while the first one is unused: otherwise somebody else holds a copy of this token.
    /// </summary>
    public RefreshToken RotateAgain(RefreshToken unused, string newTokenHash, DateTimeOffset now, TimeSpan lifetime)
    {
        if (ReplacedById != unused.Id || !unused.IsActive(now))
        {
            throw new InvalidOperationException("Only a token whose successor is unused can be rotated again.");
        }

        unused.Revoke(now);
        var successor = Create(UserId, FamilyId, newTokenHash, now, lifetime);
        ReplacedById = successor.Id;
        return successor;
    }

    public void Revoke(DateTimeOffset now) => RevokedAt ??= now;

    private static RefreshToken Create(Guid userId, Guid familyId, string tokenHash, DateTimeOffset now, TimeSpan lifetime)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(tokenHash);
        return new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            FamilyId = familyId,
            TokenHash = tokenHash,
            CreatedAt = now,
            ExpiresAt = now.Add(lifetime),
        };
    }
}
