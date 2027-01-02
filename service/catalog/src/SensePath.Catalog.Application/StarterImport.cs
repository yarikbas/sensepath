using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>
/// Brings the ready-made dataset of the release into the catalog: classes, photos (cleaned by media like any other)
/// and boxes. Runs again and again until nothing is left to do, so it also carries on after a restart, and a release
/// with other photos updates what is there.
/// </summary>
public sealed class StarterImport(IStarterContent source, ICatalogStore store, IBlobStorage blobs, ICatalogEvents events, ReadyDatasets ready, TimeProvider clock)
{
    private const int PhotosPerSave = 25;

    /// <returns><c>true</c> when the dataset is ready or this installation has none.</returns>
    public async Task<bool> RunAsync(CancellationToken ct) =>
        source.Content is not { } content || await BringAsync(content, source.ReadPhotoAsync, announce: true, ct);

    /// <param name="announce">Training learns about the dataset as a whole. Nobody trains on a whole pack.</param>
    /// <returns><c>true</c> when everything is in place, <c>false</c> while media has work to do.</returns>
    internal async Task<bool> BringAsync(StarterContent content, Func<StarterPhoto, CancellationToken, Task<byte[]>> read, bool announce, CancellationToken ct)
    {
        var classes = await ClassesAsync(content, ct);
        var dataset = await DatasetAsync(content, classes, ct);
        await AddMissingCreditsAsync(content, ct);
        if (await SyncPhotosAsync(content, classes, dataset, read, ct))
        {
            return false; // media has work to do
        }

        var images = await store.ImagesOfAsync(dataset.Id, ct);
        if (images.Any(i => i.Status == ImageStatus.Uploaded))
        {
            return false;
        }

        return await FinishAsync(content, classes, dataset, [.. images.Where(i => i.Status == ImageStatus.Processed)], announce, ct);
    }

    private async Task<Dictionary<string, ObjectClass>> ClassesAsync(StarterContent content, CancellationToken ct)
    {
        var library = (await store.LibraryClassesAsync(ct)).ToDictionary(c => c.Key, StringComparer.Ordinal);
        foreach (var missing in content.Classes.Where(c => !library.ContainsKey(c.Key)))
        {
            var created = ObjectClass.CreateLibrary(missing.Key, missing.Name, clock.GetUtcNow());
            store.Add(created);
            library.Add(created.Key, created);
        }

        return content.Classes.ToDictionary(c => c.Key, c => library[c.Key], StringComparer.Ordinal);
    }

    private async Task<Dataset> DatasetAsync(StarterContent content, Dictionary<string, ObjectClass> classes, CancellationToken ct)
    {
        var dataset = await store.FindDatasetAsync(content.Id, ct);
        if (dataset is null)
        {
            dataset = Dataset.CreateStarter(content.Id, content.Name, content.Description, classes.Values, clock.GetUtcNow());
            store.Add(dataset);
        }
        else if (dataset.Name != content.Name || dataset.Description != content.Description || !dataset.ClassIds.ToHashSet().SetEquals(classes.Values.Select(c => c.Id)))
        {
            dataset.ReopenStarter(content.Name, content.Description, classes.Values, clock.GetUtcNow());
        }

        await store.SaveChangesAsync(ct);
        return dataset;
    }

    /// <summary>Photos, also in people's copies, that were stored before credits were kept with them.</summary>
    private async Task AddMissingCreditsAsync(StarterContent content, CancellationToken ct)
    {
        var credits = content.Photos.ToDictionary(p => DatasetImage.StarterKey(content.Id, p.Id), p => p.Credit, StringComparer.Ordinal);
        foreach (var image in await store.UncreditedImagesAsync(credits.Keys, ct))
        {
            image.AddCredit(credits[image.ObjectKey]);
        }

        await store.SaveChangesAsync(ct);
    }

    /// <returns><c>true</c> when photos were added or taken away.</returns>
    private async Task<bool> SyncPhotosAsync(StarterContent content, Dictionary<string, ObjectClass> classes, Dataset dataset, Func<StarterPhoto, CancellationToken, Task<byte[]>> read, CancellationToken ct)
    {
        var images = await store.ImagesOfAsync(dataset.Id, ct);
        var wanted = content.Photos.Select(p => p.Id).ToHashSet();

        // A photo media never answered about is sent again. Files stay: people's copies may point at them.
        var gone = images.Where(i => !wanted.Contains(i.Id) || i.Rejection == PhotoRejection.NotProcessed).ToList();
        var known = images.Except(gone).Select(i => i.Id).ToHashSet();
        var added = content.Photos.Where(p => !known.Contains(p.Id)).ToList();
        if (gone.Count == 0 && added.Count == 0)
        {
            return false;
        }

        dataset.ReopenStarter(content.Name, content.Description, classes.Values, clock.GetUtcNow());
        foreach (var image in gone)
        {
            store.Remove(image);
        }

        await store.SaveChangesAsync(ct);
        foreach (var batch in added.Chunk(PhotosPerSave))
        {
            foreach (var photo in batch)
            {
                var bytes = await read(photo, ct);
                var image = DatasetImage.ForStarter(dataset, photo.Id, photo.File, bytes.Length, photo.Credit, clock.GetUtcNow());
                await blobs.PutAsync(image.ObjectKey, bytes, image.ContentType, ct);
                store.Add(image);
                events.ImageUploaded(image);
            }

            await store.SaveChangesAsync(ct);
        }

        return true;
    }

    private async Task<bool> FinishAsync(StarterContent content, Dictionary<string, ObjectClass> classes, Dataset dataset, IReadOnlyList<DatasetImage> images, bool announce, CancellationToken ct)
    {
        // A photo may also show things of a pack that is not here yet: their boxes come when the pack does.
        var things = (await store.LibraryClassesAsync(ct)).ToDictionary(c => c.Key, StringComparer.Ordinal);
        var usable = images.Select(i => i.Id).ToHashSet();
        var boxes = content.Photos
            .Where(p => usable.Contains(p.Id))
            .SelectMany(p => p.Boxes.Where(b => things.ContainsKey(b.Label)).Select(b => Annotation.Create(dataset.Id, p.Id, things[b.Label].Id, b.X, b.Y, b.Width, b.Height)))
            .ToList();
        var stored = await store.AnnotationsOfAsync(dataset.Id, ct);
        if (dataset.Status == DatasetStatus.Ready && stored.Select(Place).ToHashSet().SetEquals(boxes.Select(Place)))
        {
            return true;
        }

        var now = clock.GetUtcNow();
        dataset.ReopenStarter(content.Name, content.Description, classes.Values, now);
        dataset.MarkStarterReady(now);
        await store.ReplaceAnnotationsAsync(dataset.Id, boxes, ct);
        if (announce)
        {
            await ready.AnnounceAsync(dataset, images, boxes, newPhotos: 0, checkedBy: new Dictionary<Guid, int>(), now, ct);
        }

        await store.SaveChangesAsync(ct);
        return true;
    }

    private static (Guid Image, Guid Class, double X, double Y, double Width, double Height) Place(Annotation a) =>
        (a.ImageId, a.ClassId, a.X, a.Y, a.Width, a.Height);
}
