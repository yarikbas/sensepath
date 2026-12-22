using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>Use cases for object classes and datasets.</summary>
public sealed class CatalogService(ICatalogStore store, ICatalogEvents events, TimeProvider clock)
{
    public Task<IReadOnlyList<ObjectClass>> ListClassesAsync(Caller caller, CancellationToken ct) =>
        store.VisibleClassesAsync(caller.UserId, ct);

    public async Task<ObjectClass> CreateClassAsync(Caller caller, string key, string name, bool library, CancellationToken ct)
    {
        if (library && !caller.IsAdmin)
        {
            throw new ForbiddenException("Only an admin adds library classes.");
        }

        var created = library
            ? ObjectClass.CreateLibrary(key, name, clock.GetUtcNow())
            : ObjectClass.CreatePersonal(caller.UserId, key, name, clock.GetUtcNow());
        if (await store.ClassKeyTakenAsync(created.Key, created.OwnerId, ct))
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

    public Task<Page<Dataset>> ListDatasetsAsync(Caller caller, DatasetQuery query, CancellationToken ct) =>
        store.ListDatasetsAsync(caller.UserId, query, ct);

    public async Task<Dataset> GetDatasetAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var dataset = await store.FindDatasetAsync(id, ct);
        return dataset is not null && (dataset.OwnerId == caller.UserId || caller.IsAdmin)
            ? dataset
            : throw new NotFoundException("Dataset not found.");
    }

    public async Task<Dataset> CreateDatasetAsync(Caller caller, string name, string? description, IReadOnlyCollection<Guid> classIds, CancellationToken ct, DatasetKind kind = DatasetKind.Training)
    {
        var dataset = Dataset.Create(caller.UserId, name, description, await ClassesAsync(classIds, ct), clock.GetUtcNow(), kind);
        store.Add(dataset);
        await store.SaveChangesAsync(ct);
        return dataset;
    }

    public async Task<Dataset> UpdateDatasetAsync(Caller caller, Guid id, string name, string? description, IReadOnlyCollection<Guid> classIds, CancellationToken ct)
    {
        var dataset = await OwnDatasetAsync(caller, id, ct);
        dataset.Update(name, description, await ClassesAsync(classIds, ct), clock.GetUtcNow());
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
        await DeleteAsync(await OwnDatasetAsync(caller, id, ct), ct);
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
        await store.DeleteClassesAndConsentAsync(userId, ct);
    }

    /// <summary>Personal item: check the photos, mark it ready and announce its reference photos.</summary>
    public async Task<Dataset> MarkPersonalReadyAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var item = await OwnDatasetAsync(caller, id, ct);
        var images = await store.ImagesOfAsync(id, ct);
        var photos = images.Where(i => i.Status == ImageStatus.Processed && i.CleanKey is not null).Select(i => i.CleanKey!).ToList();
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

    internal async Task<Dataset> OwnDatasetAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var dataset = await store.FindDatasetAsync(id, ct);
        return dataset?.OwnerId == caller.UserId ? dataset : throw new NotFoundException("Dataset not found.");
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
