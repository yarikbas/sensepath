namespace SensePath.Devices.Domain;

public enum PackageStatus
{
    Requested = 0,
    Ready = 1,
    Failed = 2,

    /// <summary>The file is deleted, because a personal item with photos in it was.</summary>
    Removed = 3,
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

    /// <summary>The configuration inside, <c>null</c> when only a model was asked for. It may be deleted since.</summary>
    public Guid? ConfigurationId { get; private set; }

    /// <summary>What it was called then.</summary>
    public string? ConfigurationName { get; private set; }

    public int? ConfigurationRevision { get; private set; }

    /// <summary>Personal items whose photos are inside.</summary>
    public IReadOnlyList<Guid> PersonalItemIds { get; private set; } = [];

    /// <summary>
    /// Which state of each item is inside: its <see cref="PersonalItem.ChangedAt"/>, in the order of the ids. The time
    /// of the request would not do, because a change may be heard of after it.
    /// </summary>
    public IReadOnlyList<DateTimeOffset> PersonalItemTimes { get; private set; } = [];

    public PackageStatus Status { get; private set; }

    public string? Bucket { get; private set; }

    public string? Key { get; private set; }

    public long? SizeBytes { get; private set; }

    public string? Sha256 { get; private set; }

    public string? Error { get; private set; }

    public DateTimeOffset RequestedAt { get; private set; }

    public DateTimeOffset? ReadyAt { get; private set; }

    public static DevicePackage Request(
        Guid ownerId, PublishedModel model, int configVersion, IReadOnlyList<PersonalItem> personalItems, Configuration? configuration, DateTimeOffset now) => new()
        {
            Id = Guid.CreateVersion7(now),
            OwnerId = ownerId,
            ModelId = model.ModelId,
            ModelVersion = model.Version,
            ModelName = model.DisplayName,
            ConfigVersion = configVersion,
            ConfigurationId = configuration?.Id,
            ConfigurationName = configuration?.Name,
            ConfigurationRevision = configuration?.Revision,
            PersonalItemIds = [.. personalItems.Select(i => i.ItemId)],
            PersonalItemTimes = [.. personalItems.Select(i => i.ChangedAt)],
            Status = PackageStatus.Requested,
            RequestedAt = now,
        };

    /// <summary>The packager finished, perhaps after it was given up. A repeated event changes nothing.</summary>
    /// <returns><c>false</c> when the package was removed meanwhile, so its file must not stay.</returns>
    public bool Built(string bucket, string key, long sizeBytes, string sha256, DateTimeOffset now)
    {
        if (Status is PackageStatus.Requested or PackageStatus.Failed)
        {
            (Status, Bucket, Key, SizeBytes, Sha256, ReadyAt, Error) = (PackageStatus.Ready, bucket, key, sizeBytes, sha256, now, null);
        }

        return Status == PackageStatus.Ready;
    }

    /// <summary>Its file is gone or will be as soon as the packager reports it.</summary>
    public void Remove() =>
        (Status, Bucket, Key, SizeBytes, Sha256, Error) = (PackageStatus.Removed, null, null, null, null, null);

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
