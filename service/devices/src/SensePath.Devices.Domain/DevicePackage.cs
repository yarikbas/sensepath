namespace SensePath.Devices.Domain;

public enum PackageStatus
{
    Requested = 0,
    Ready = 1,
    Failed = 2,
}

/// <summary>A signed bundle (model + labels + config) built by the packager for one user's wearables.</summary>
public sealed class DevicePackage
{
    public const int MaxErrorLength = 1000;

    private DevicePackage()
    {
    }

    public Guid Id { get; private set; }

    public Guid OwnerId { get; private set; }

    public Guid ModelId { get; private set; }

    public int ModelVersion { get; private set; }

    public string ModelName { get; private set; } = string.Empty;

    public int ConfigVersion { get; private set; }

    public PackageStatus Status { get; private set; }

    public string? Bucket { get; private set; }

    public string? Key { get; private set; }

    public long? SizeBytes { get; private set; }

    public string? Sha256 { get; private set; }

    public string? Error { get; private set; }

    public DateTimeOffset RequestedAt { get; private set; }

    public DateTimeOffset? ReadyAt { get; private set; }

    public static DevicePackage Request(Guid ownerId, Guid modelId, int modelVersion, string modelName, int configVersion, DateTimeOffset now) => new()
    {
        Id = Guid.CreateVersion7(now),
        OwnerId = ownerId,
        ModelId = modelId,
        ModelVersion = modelVersion,
        ModelName = modelName,
        ConfigVersion = configVersion,
        Status = PackageStatus.Requested,
        RequestedAt = now,
    };

    /// <summary>The packager finished. Results for a package that already ended are ignored (events can repeat).</summary>
    public void Built(string bucket, string key, long sizeBytes, string sha256, DateTimeOffset now)
    {
        if (Status != PackageStatus.Requested)
        {
            return;
        }

        (Status, Bucket, Key, SizeBytes, Sha256, ReadyAt) = (PackageStatus.Ready, bucket, key, sizeBytes, sha256, now);
    }

    public void Fail(string reason, DateTimeOffset now)
    {
        if (Status != PackageStatus.Requested)
        {
            return;
        }

        Status = PackageStatus.Failed;
        Error = reason.Length > MaxErrorLength ? reason[..MaxErrorLength] : reason;
        ReadyAt = now;
    }
}
