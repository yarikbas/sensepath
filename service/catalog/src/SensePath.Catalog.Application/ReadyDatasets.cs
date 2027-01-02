using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>Hands a finished dataset to training: writes its manifest and announces <c>DatasetReady</c>. The caller saves.</summary>
public sealed class ReadyDatasets(IBlobStorage blobs, ICatalogEvents events, CatalogService catalog)
{
    /// <param name="newPhotos">Photos the owner earns a discount for.</param>
    /// <param name="checkedBy">Annotators and how many boxes each drew or checked: they earn a discount too.</param>
    public async Task AnnounceAsync(
        Dataset dataset, IReadOnlyList<DatasetImage> images, IReadOnlyList<Annotation> annotations, int newPhotos, IReadOnlyDictionary<Guid, int> checkedBy, DateTimeOffset now, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        ArgumentNullException.ThrowIfNull(images);
        ArgumentNullException.ThrowIfNull(annotations);
        // What else annotators have marked is for the catalogue: a model learns the classes of its dataset.
        annotations = [.. annotations.Where(a => dataset.ClassIds.Contains(a.ClassId))];
        var classes = (await catalog.ClassesOfAsync(dataset, ct)).OrderBy(c => c.Key, StringComparer.Ordinal).ToList();

        // The manifest goes first: if the commit then fails, the file nobody knows of goes with the dataset.
        var manifestKey = DatasetManifest.NewKey(dataset.Id);
        await blobs.PutAsync(manifestKey, DatasetManifest.Build(dataset, classes, images, annotations).ToJson(), "application/json", ct);
        events.DatasetReady(dataset, classes, images.Count, newPhotos, annotations.Count, manifestKey, checkedBy, now);
    }
}
