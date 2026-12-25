using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>Use cases for object classes and datasets.</summary>
public sealed class CatalogService(ICatalogStore store, ICatalogEvents events, TimeProvider clock)
{
    public Task<IReadOnlyList<ObjectClass>> ListClassesAsync(Caller caller, CancellationToken ct) =>
        store.VisibleClassesAsync(caller.UserId, ct);

    /// <summary>Kinds of things people want recognised and the catalogue does not have, the most wanted first.</summary>
    public Task<IReadOnlyList<WantedClass>> WantedClassesAsync(CancellationToken ct) => store.WantedClassesAsync(ct);

    /// <summary>A class of the caller's own. Library classes come only with the photos of the ready-made dataset.</summary>
    public async Task<ObjectClass> CreateClassAsync(Caller caller, string key, string name, CancellationToken ct)
    {
        var created = ObjectClass.CreatePersonal(caller.UserId, key, name, clock.GetUtcNow());
        if (await store.ClassKeyTakenAsync(created.Key, caller.UserId, ct))
        {
            throw new DomainException("ClassKeyTaken", $"A class with key '{key}' already exists.");
        }

        store.Add(created);
        await store.SaveChangesAsync(ct);
        return created;
    }

    public async Task DeleteClassAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var found = await store.FindClassAsync(id, ct);
        var mayDelete = found is not null && (found.IsLibrary ? caller.IsAdmin : found.OwnerId == caller.UserId);
        if (found is null || !mayDelete)
        {
            throw new NotFoundException("Class not found.");
        }

        if (await store.ClassInUseAsync(id, ct))
        {
            throw new DomainException("ClassInUse", "The class is used by a dataset.");
        }

        store.Remove(found);
        await store.SaveChangesAsync(ct);
    }

    /// <summary>The caller's datasets of the kinds their roles keep.</summary>
    public Task<Page<Dataset>> ListDatasetsAsync(Caller caller, DatasetQuery query, CancellationToken ct) =>
        store.ListDatasetsAsync(caller.UserId, [.. Enum.GetValues<DatasetKind>().Where(k => caller.Keeps(k) && (query.Kind is null || query.Kind == k))], query, ct);

    public async Task<Dataset> GetDatasetAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var dataset = await store.FindDatasetAsync(id, ct);
        // Personal items ("мої ключі") are private to their owner. Admins moderate training data and
        // helpers see the starter, but neither may read another person's personal photos.
        if (dataset is not null && dataset.Kind == DatasetKind.Training && (caller.IsAdmin || (dataset.IsStarter && caller.IsHelper)))
        {
            return dataset;
        }

        return Own(caller, dataset);
    }

    public async Task<Dataset> CreateDatasetAsync(Caller caller, string name, string? description, IReadOnlyCollection<Guid> classIds, CancellationToken ct, DatasetKind kind = DatasetKind.Training)
    {
        RequireKeeps(caller, kind);
        var dataset = Dataset.Create(caller.UserId, name, description, await ClassesAsync(classIds, ct), clock.GetUtcNow(), kind);
        store.Add(dataset);
        await store.SaveChangesAsync(ct);
        return dataset;
    }

    public async Task<Dataset> UpdateDatasetAsync(Caller caller, Guid id, string name, string? description, IReadOnlyCollection<Guid> classIds, CancellationToken ct)
    {
        var dataset = await OwnDatasetAsync(caller, id, ct);
        dataset.Update(name, description, await ClassesAsync(classIds, ct), clock.GetUtcNow());
        store.Remove((await store.AnnotationsOfAsync(id, ct)).Where(b => !dataset.ClassIds.Contains(b.ClassId)));
        await store.SaveChangesAsync(ct);
        return dataset;
    }

    /// <summary>The classes of a dataset, ordered by name.</summary>
    public async Task<IReadOnlyList<ObjectClass>> ClassesOfAsync(Dataset dataset, CancellationToken ct) =>
        [.. (await store.FindClassesAsync(dataset.ClassIds, ct)).OrderBy(c => c.Name, StringComparer.CurrentCulture)];

    /// <summary>
    /// Deletes the dataset with its photos and boxes. Files and the labeling project go right after, in the
    /// background (<see cref="Leftovers"/>); the event makes other services delete their models and packages.
    /// </summary>
    public async Task DeleteDatasetAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var dataset = await OwnDatasetAsync(caller, id, ct);
        if (dataset is { Status: DatasetStatus.Ready, Kind: DatasetKind.Training })
        {
            await store.RememberRewardedAsync(id, ct);
        }

        await DeleteAsync(dataset, ct);
        await store.SaveChangesAsync(ct);
    }

    /// <summary>Deletes everything a person has here. Runs while <c>UserDeleted</c> is handled, in its transaction.</summary>
    public async Task DeleteUserAsync(Guid userId, CancellationToken ct)
    {
        foreach (var dataset in await store.DatasetsOfAsync(userId, ct))
        {
            await DeleteAsync(dataset, ct);
        }

        await store.SaveChangesAsync(ct); // boxes and datasets hold on to the classes
        await store.DeletePersonAsync(userId, ct);
    }

    /// <summary>Personal item: check the photos, mark it ready and announce its reference photos.</summary>
    public async Task<Dataset> MarkPersonalReadyAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var item = await OwnDatasetAsync(caller, id, ct);
        var images = await store.ImagesOfAsync(id, ct);
        // The same picture sent twice shows no other side of the item. Photos that only look alike do count.
        var photos = images
            .Where(i => i.Status == ImageStatus.Processed && i.CleanKey is not null)
            .DistinctBy(i => (i.PerceptualHash, i.PerceptualHash is null ? i.Id : Guid.Empty))
            .Select(i => i.CleanKey!)
            .ToList();
        var now = clock.GetUtcNow();
        item.MarkPersonalReady(photos.Count, images.Count(i => i.Status == ImageStatus.Uploaded), now);
        var itemClass = (await store.FindClassesAsync(item.ClassIds, ct)).Single();
        events.PersonalItemReady(item, itemClass, photos, now);
        await store.SaveChangesAsync(ct);
        return item;
    }

    public async Task<Dataset> ReopenPersonalAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var item = await OwnDatasetAsync(caller, id, ct);
        var now = clock.GetUtcNow();
        item.ReopenPersonal(now);
        events.PersonalItemRemoved(item, now);
        await store.SaveChangesAsync(ct);
        return item;
    }

    private async Task DeleteAsync(Dataset dataset, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        store.AddRange((await store.ImagesOfAsync(dataset.Id, ct)).SelectMany(i => i.Leftovers(now)));
        store.AddRange([Leftover.File(DatasetManifest.KeyFor(dataset.Id), now)]);
        if (dataset.LabelingProjectId is { } project)
        {
            store.AddRange([Leftover.LabelingProject(project, now)]);
        }

        store.Remove(dataset);
        events.DatasetDeleted(dataset, now);
    }

    internal async Task<Dataset> OwnDatasetAsync(Caller caller, Guid id, CancellationToken ct) =>
        Own(caller, await store.FindDatasetAsync(id, ct));

    private static Dataset Own(Caller caller, Dataset? dataset)
    {
        if (dataset is null || dataset.OwnerId != caller.UserId)
        {
            throw new NotFoundException("Dataset not found.");
        }

        RequireKeeps(caller, dataset.Kind);
        return dataset;
    }

    private static void RequireKeeps(Caller caller, DatasetKind kind)
    {
        if (!caller.Keeps(kind))
        {
            throw new ForbiddenException(kind == DatasetKind.Training
                ? "Training datasets are for helpers."
                : "Own items are for people who use a device.");
        }
    }

    private async Task<IReadOnlyList<ObjectClass>> ClassesAsync(IReadOnlyCollection<Guid> ids, CancellationToken ct)
    {
        var distinct = ids.Distinct().ToList();
        var found = await store.FindClassesAsync(distinct, ct);
        return found.Count == distinct.Count
            ? found
            : throw new DomainException("ClassNotFound", "One of the classes does not exist.");
    }
}
