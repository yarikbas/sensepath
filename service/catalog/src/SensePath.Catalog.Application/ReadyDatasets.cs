using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>Hands a finished dataset to training: writes its manifest and announces <c>DatasetReady</c>. The caller saves.</summary>
public sealed class ReadyDatasets(IBlobStorage blobs, ICatalogEvents events, CatalogService catalog)
{
    /// <param name="newPhotos">Photos the owner earns a discount for.</param>
    /// <param name="approvedBy">The admin who earns a discount for checking; nobody for ready-made photos.</param>
    public async Task AnnounceAsync(
        Dataset dataset, IReadOnlyList<DatasetImage> images, IReadOnlyList<Annotation> annotations, int newPhotos, Guid? approvedBy, DateTimeOffset now, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        ArgumentNullException.ThrowIfNull(images);
        ArgumentNullException.ThrowIfNull(annotations);
        var classes = (await catalog.ClassesOfAsync(dataset, ct)).OrderBy(c => c.Key, StringComparer.Ordinal).ToList();

        // The manifest goes first: if the commit then fails, a stale file is simply overwritten next time.
        var manifestKey = DatasetManifest.KeyFor(dataset.Id);
        await blobs.PutAsync(manifestKey, DatasetManifest.Build(dataset, classes, images, annotations).ToJson(), "application/json", ct);
        events.DatasetReady(dataset, classes, images.Count, newPhotos, annotations.Count, manifestKey, approvedBy, now);
    }
}
