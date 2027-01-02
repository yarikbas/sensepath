using SensePath.Devices.Domain;

namespace SensePath.Devices.Application;

/// <summary>
/// Applies what other services announce: published models (training), built packages (packager), class names and
/// personal items (catalog) and deleted people (identity). Files are deleted before the rows that name them, so while storage is down
/// nothing changes and the event is tried again.
/// </summary>
public sealed class PackageResults(IDevicesStore store, IPackageFiles files, TimeProvider clock)
{
    private static readonly TimeSpan AnswerLimit = TimeSpan.FromDays(1);

    public async Task ModelPublishedAsync(PublishedModel model, CancellationToken ct)
    {
        if (await store.IsDeletedAsync(model.OwnerId, ct))
        {
            return;
        }

        store.Upsert(model);
        await store.SaveAsync(ct);
    }

    public async Task ModelUnpublishedAsync(Guid modelId, CancellationToken ct)
    {
        var model = await store.FindModelAsync(modelId, ct);
        if (model is not null)
        {
            store.Remove(model);
            await store.SaveAsync(ct);
        }
    }

    public async Task ClassNamesAsync(Guid datasetId, Guid ownerId, IReadOnlyDictionary<string, string> names, DateTimeOffset at, CancellationToken ct)
    {
        if (await store.FindClassNamesAsync(datasetId, ct) is { } known)
        {
            known.Replace(names, at);
        }
        else if (!await store.IsDeletedAsync(ownerId, ct))
        {
            store.Add(DatasetClassNames.Of(datasetId, ownerId, names, at));
        }

        await store.SaveAsync(ct);
    }

    public async Task PersonalItemReadyAsync(
        Guid itemId, Guid ownerId, string name, string classKey, string bucket, IReadOnlyList<string> photoKeys, DateTimeOffset readyAt, CancellationToken ct)
    {
        var item = await store.FindPersonalItemAsync(itemId, ct);
        if (item is null && !await store.IsDeletedAsync(ownerId, ct))
        {
            store.Add(PersonalItem.Ready(itemId, ownerId, name, classKey, bucket, photoKeys, readyAt));
        }
        else
        {
            item?.Apply(name, classKey, bucket, photoKeys, readyAt);
        }

        await store.SaveAsync(ct);
    }

    public async Task PersonalItemRemovedAsync(Guid itemId, Guid ownerId, DateTimeOffset removedAt, CancellationToken ct)
    {
        var item = await store.FindPersonalItemAsync(itemId, ct);
        if (item is null)
        {
            // A removal seen first still leaves a tombstone, so a late ready event cannot bring the item back.
            item = PersonalItem.Ready(itemId, ownerId, string.Empty, string.Empty, string.Empty, [], DateTimeOffset.MinValue);
            store.Add(item);
        }

        item.Remove(removedAt);
        await store.SaveAsync(ct);
    }

    /// <summary>What the person wanted is in the catalogue now, and so it is in their configurations.</summary>
    public async Task WantedThingCollectedAsync(Guid itemId, Guid ownerId, string classKey, CancellationToken ct)
    {
        foreach (var configuration in await store.ConfigurationsAsync(ownerId, ct))
        {
            configuration.TakeFromCatalogue(itemId, classKey, clock.GetUtcNow());
        }

        await store.SaveAsync(ct);
    }

    /// <summary>
    /// The item is gone for good, unlike <see cref="PersonalItemRemovedAsync"/>, which also happens when its owner
    /// changes the photos. Packages with its photos go too, and configurations go on without it.
    /// </summary>
    public async Task DatasetDeletedAsync(Guid datasetId, Guid ownerId, CancellationToken ct)
    {
        foreach (var package in await store.PackagesWithAsync(datasetId, ct))
        {
            await DeleteFileAsync(package, ct);
            package.Remove();
        }

        foreach (var configuration in await store.ConfigurationsAsync(ownerId, ct))
        {
            configuration.Forget(datasetId, clock.GetUtcNow());
        }

        if (await store.FindPersonalItemAsync(datasetId, ct) is { } item)
        {
            store.Remove(item);
        }

        if (await store.FindClassNamesAsync(datasetId, ct) is { } names)
        {
            store.Remove(names);
        }

        await store.SaveAsync(ct);
    }

    public async Task UserDeletedAsync(Guid userId, CancellationToken ct)
    {
        foreach (var package in await store.PackagesWithFileAsync(userId, ct))
        {
            await DeleteFileAsync(package, ct);
        }

        await store.DeleteUserAsync(userId, clock.GetUtcNow(), ct);
        // Drop the block row too, so the deleted account leaves nothing behind.
        await store.MarkOwnerDeletedAsync(userId, ct);
    }

    public async Task BuiltAsync(Guid packageId, string bucket, string key, long size, string sha256, CancellationToken ct)
    {
        var package = await store.FindPackageAsync(packageId, ct);
        if (package is null || !package.Built(bucket, key, size, sha256, clock.GetUtcNow()))
        {
            // Its photos or its owner were deleted while the packager worked.
            await files.DeleteAsync(bucket, key, ct);
        }

        await store.SaveAsync(ct);
    }

    public async Task FailedAsync(Guid packageId, string reason, CancellationToken ct)
    {
        var package = await store.FindPackageAsync(packageId, ct);
        package?.Fail(reason, clock.GetUtcNow());
        await store.SaveAsync(ct);
    }

    /// <summary>Nobody should wait for ever for a package whose request or answer got lost.</summary>
    public async Task GiveUpAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        foreach (var package in await store.UnansweredPackagesAsync(now - AnswerLimit, ct))
        {
            package.Fail("The packager gave no answer for a day.", now);
        }

        await store.SaveAsync(ct);
    }

    private Task DeleteFileAsync(DevicePackage package, CancellationToken ct) =>
        package is { Bucket: { } bucket, Key: { } key } ? files.DeleteAsync(bucket, key, ct) : Task.CompletedTask;
}
