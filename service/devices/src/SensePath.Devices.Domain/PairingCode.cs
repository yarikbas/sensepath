namespace SensePath.Devices.Domain;

/// <summary>A 6-digit code the user reads from the website and enters on the wearable. One use, 10 minutes.</summary>
public sealed class PairingCode
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);

    private PairingCode()
    {
    }

    public string Code { get; private set; } = string.Empty;

    public Guid OwnerId { get; private set; }

    public DateTimeOffset ExpiresAt { get; private set; }

    public DateTimeOffset? UsedAt { get; private set; }

    public static PairingCode Create(Guid ownerId, string code, DateTimeOffset now) =>
        new() { Code = code, OwnerId = ownerId, ExpiresAt = now.Add(Lifetime) };

    public void Use(DateTimeOffset now)
    {
        if (UsedAt is not null || now > ExpiresAt)
        {
            throw new DomainException("PairingCodeInvalid", "The pairing code is wrong, used or expired.");
        }

        UsedAt = now;
    }
}
