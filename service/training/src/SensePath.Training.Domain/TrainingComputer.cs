namespace SensePath.Training.Domain;

/// <summary>
/// A computer that trains models for the site: the user's own, or the shared server an admin connected.
/// Its program asks the site for work over HTTPS, so the computer needs no open port and no access to
/// Kafka or storage. It signs in with a secret key; only the key's hash is stored.
/// </summary>
public sealed class TrainingComputer
{
    public const int MaxNameLength = 50;

    /// <summary>The program asks for work every few seconds; writing every visit down would only load the database.</summary>
    private static readonly TimeSpan SeenPrecision = TimeSpan.FromSeconds(15);

    private static readonly TimeSpan OnlineWindow = TimeSpan.FromMinutes(1);

    private TrainingComputer()
    {
    }

    public Guid Id { get; private set; }

    public Guid OwnerId { get; private set; }

    public string Name { get; private set; } = string.Empty;

    /// <summary>Whose jobs it takes: its owner's (<see cref="TrainingPlace.OwnComputer"/>) or everyone's.</summary>
    public TrainingPlace Place { get; private set; }

    /// <summary>Hex SHA-256 of the key.</summary>
    public string KeyHash { get; private set; } = string.Empty;

    public DateTimeOffset ConnectedAt { get; private set; }

    public DateTimeOffset? LastSeenAt { get; private set; }

    public DateTimeOffset? DisconnectedAt { get; private set; }

    public bool IsActive => DisconnectedAt is null;

    public static TrainingComputer Connect(Guid ownerId, string? name, TrainingPlace place, string keyHash, DateTimeOffset now)
    {
        var trimmed = name?.Trim() ?? string.Empty;
        if (trimmed.Length is 0 or > MaxNameLength)
        {
            throw new DomainException("InvalidComputerName", $"Computer name is required (up to {MaxNameLength} characters).");
        }

        return new TrainingComputer { Id = Guid.CreateVersion7(now), OwnerId = ownerId, Name = trimmed, Place = place, KeyHash = keyHash, ConnectedAt = now };
    }

    /// <returns>Whether the visit is worth saving.</returns>
    public bool Seen(DateTimeOffset now)
    {
        if (LastSeenAt is { } last && now - last < SeenPrecision)
        {
            return false;
        }

        LastSeenAt = now;
        return true;
    }

    public bool IsOnline(DateTimeOffset now) => IsActive && LastSeenAt is { } last && now - last < OnlineWindow;

    public void Disconnect(DateTimeOffset now) => DisconnectedAt ??= now;
}
