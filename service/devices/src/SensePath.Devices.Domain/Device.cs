namespace SensePath.Devices.Domain;

/// <summary>A wearable paired to a user. It authenticates with a secret token; only its hash is stored.</summary>
public sealed class Device
{
    public const int MaxNameLength = 50;

    private Device()
    {
    }

    public Guid Id { get; private set; }

    public Guid OwnerId { get; private set; }

    public string Name { get; private set; } = string.Empty;

    /// <summary>Hex SHA-256 of the device token.</summary>
    public string TokenHash { get; private set; } = string.Empty;

    public DateTimeOffset PairedAt { get; private set; }

    public DateTimeOffset? LastSeenAt { get; private set; }

    public DateTimeOffset? RevokedAt { get; private set; }

    public Guid? InstalledPackageId { get; private set; }

    public bool IsActive => RevokedAt is null;

    public static Device Pair(Guid ownerId, string name, string tokenHash, DateTimeOffset now)
    {
        return new Device { Id = Guid.CreateVersion7(now), OwnerId = ownerId, Name = ValidName(name), TokenHash = tokenHash, PairedAt = now };
    }

    internal static string ValidName(string? name)
    {
        var trimmed = name?.Trim() ?? string.Empty;
        return trimmed.Length is 0 or > MaxNameLength
            ? throw new DomainException("InvalidDeviceName", $"Device name is required (up to {MaxNameLength} characters).")
            : trimmed;
    }

    /// <summary>Never half an emoji: the database refuses such a text.</summary>
    internal static string Cut(string text, int most) =>
        text.Length <= most ? text : text[..(char.IsHighSurrogate(text[most - 1]) ? most - 1 : most)];

    public void Seen(DateTimeOffset now) => LastSeenAt = now;

    public void Installed(Guid packageId) => InstalledPackageId = packageId;

    public void Revoke(DateTimeOffset now) => RevokedAt ??= now;
}
