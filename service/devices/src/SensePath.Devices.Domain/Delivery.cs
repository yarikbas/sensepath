namespace SensePath.Devices.Domain;

public enum DeliveryKind
{
    Downloaded = 0,
    Installed = 1,
    Failed = 2,
}

/// <summary>One line of the delivery log: what a device did with a package.</summary>
public sealed class Delivery
{
    public const int MaxDetailLength = 500;

    private Delivery()
    {
    }

    public Guid Id { get; private set; }

    public Guid DeviceId { get; private set; }

    public Guid PackageId { get; private set; }

    public DeliveryKind Kind { get; private set; }

    public string? Detail { get; private set; }

    public DateTimeOffset At { get; private set; }

    public static Delivery Record(Guid deviceId, Guid packageId, DeliveryKind kind, string? detail, DateTimeOffset now) => new()
    {
        Id = Guid.CreateVersion7(now),
        DeviceId = deviceId,
        PackageId = packageId,
        Kind = kind,
        Detail = detail is { Length: > MaxDetailLength } ? detail[..MaxDetailLength] : detail,
        At = now,
    };
}
