namespace SensePath.Devices.Domain;

/// <summary>One saved state of a user's device settings. Versions are never changed, only added.</summary>
public sealed class ConfigVersion
{
    private ConfigVersion()
    {
    }

    public Guid Id { get; private set; }

    public Guid OwnerId { get; private set; }

    public int Version { get; private set; }

    public DeviceSettings Settings { get; private set; } = DeviceSettings.Default;

    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>What the device does until something is saved: no version yet.</summary>
    public static ConfigVersion Unsaved(Guid ownerId, DateTimeOffset now) => new() { OwnerId = ownerId, CreatedAt = now };

    public static ConfigVersion Create(Guid ownerId, ConfigVersion? previous, DeviceSettings settings, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(settings);
        settings.Validate();
        return new ConfigVersion
        {
            Id = Guid.CreateVersion7(now),
            OwnerId = ownerId,
            Version = (previous?.Version ?? 0) + 1,
            Settings = settings,
            CreatedAt = now,
        };
    }
}
