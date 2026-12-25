namespace SensePath.Devices.Domain;

/// <summary>
/// A wearable whose owner has just pressed "connect" on it. For a few minutes the website shows it to people in the
/// same network, and one of them takes it. The device keeps the secret it got here; when somebody takes the
/// device, the same secret becomes its token.
/// </summary>
public sealed class VisibleDevice
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(3);

    private VisibleDevice()
    {
    }

    public Guid Id { get; private set; }

    /// <summary>Differs from the names of the other devices visible in the network: the device says it aloud, and the person picks by it.</summary>
    public string Name { get; private set; } = string.Empty;

    /// <summary>The network the device called from (<see cref="Domain.Network"/>).</summary>
    public string Network { get; private set; } = string.Empty;

    /// <summary>Hex SHA-256 of the secret.</summary>
    public string TokenHash { get; private set; } = string.Empty;

    /// <summary>What this device was until now, when it is being paired again.</summary>
    public Guid? PreviousDeviceId { get; private set; }

    public DateTimeOffset VisibleUntil { get; private set; }

    /// <summary>Set once somebody has taken it.</summary>
    public Guid? DeviceId { get; private set; }

    public Guid? OwnerId { get; private set; }

    public static VisibleDevice Show(string name, IReadOnlyCollection<string> namesAround, string network, string tokenHash, Guid? previousDeviceId, DateTimeOffset now) =>
        new()
        {
            Id = Guid.CreateVersion7(now),
            Name = Distinct(Device.ValidName(name), namesAround),
            Network = network,
            TokenHash = tokenHash,
            PreviousDeviceId = previousDeviceId,
            VisibleUntil = now.Add(Lifetime),
        };

    public bool IsVisible(DateTimeOffset now) => DeviceId is null && now < VisibleUntil;

    public Device Take(Guid ownerId, DateTimeOffset now)
    {
        var device = Device.Pair(ownerId, Name, TokenHash, now);
        (DeviceId, OwnerId) = (device.Id, ownerId);
        return device;
    }

    private static string Distinct(string name, IReadOnlyCollection<string> namesAround)
    {
        var distinct = name;
        for (var n = 2; namesAround.Contains(distinct, StringComparer.OrdinalIgnoreCase); n++)
        {
            var number = $" {n}";
            distinct = name[..Math.Min(name.Length, Device.MaxNameLength - number.Length)] + number;
        }

        return distinct;
    }
}
