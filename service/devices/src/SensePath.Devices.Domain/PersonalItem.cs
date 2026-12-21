namespace SensePath.Devices.Domain;

/// <summary>
/// A user's own thing ("мої ключі") copied from catalog.dataset-events. The device tells it apart from
/// other things of the same class by comparing with these reference photos. Events can arrive out of
/// order, so the newest one (by its time) wins and a removal is kept as a tombstone.
/// </summary>
public sealed class PersonalItem
{
    private PersonalItem()
    {
    }

    public Guid ItemId { get; private set; }

    public Guid OwnerId { get; private set; }

    public string Name { get; private set; } = string.Empty;

    public string ClassKey { get; private set; } = string.Empty;

    public string Bucket { get; private set; } = string.Empty;

    public IReadOnlyList<string> PhotoKeys { get; private set; } = [];

    /// <summary>Time of the last event applied (ready or removed).</summary>
    public DateTimeOffset ChangedAt { get; private set; }

    public DateTimeOffset? RemovedAt { get; private set; }

    public bool IsActive => RemovedAt is null;

    public static PersonalItem Ready(
        Guid itemId, Guid ownerId, string name, string classKey, string bucket, IReadOnlyList<string> photoKeys, DateTimeOffset readyAt) => new()
        {
            ItemId = itemId,
            OwnerId = ownerId,
            Name = name,
            ClassKey = classKey,
            Bucket = bucket,
            PhotoKeys = photoKeys,
            ChangedAt = readyAt,
        };

    /// <summary>Applies a ready event; returns false when it is older than what is already known.</summary>
    public bool Apply(string name, string classKey, string bucket, IReadOnlyList<string> photoKeys, DateTimeOffset readyAt)
    {
        if (readyAt <= ChangedAt)
        {
            return false;
        }

        Name = name;
        ClassKey = classKey;
        Bucket = bucket;
        PhotoKeys = photoKeys;
        ChangedAt = readyAt;
        RemovedAt = null;
        return true;
    }

    public void Remove(DateTimeOffset removedAt)
    {
        if (removedAt < ChangedAt)
        {
            return;
        }

        RemovedAt = removedAt;
        ChangedAt = removedAt;
    }
}
