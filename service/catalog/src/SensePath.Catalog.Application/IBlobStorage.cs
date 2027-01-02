namespace SensePath.Catalog.Application;

/// <summary>Facts about a stored object.</summary>
public sealed record BlobInfo(long SizeBytes, string? ContentType);

/// <summary>
/// Port to blob storage (S3 adapter for SeaweedFS locally; Azure Blob adapter later). Files never
/// pass through the services: clients upload and download with short-lived signed links.
/// </summary>
public interface IBlobStorage
{
    /// <summary>A link that lets the holder PUT exactly one object with this content type until it expires.</summary>
    Uri CreateUploadUrl(string key, string contentType, TimeSpan lifetime);

    /// <summary>A link that lets the holder GET the object until it expires.</summary>
    Uri CreateDownloadUrl(string key, TimeSpan lifetime);

    /// <summary><c>null</c> when nothing is stored under <paramref name="key"/>.</summary>
    Task<BlobInfo?> GetInfoAsync(string key, CancellationToken cancellationToken);

    /// <summary>Deleting a missing object is not an error.</summary>
    Task DeleteAsync(string key, CancellationToken cancellationToken);

    /// <summary>Deletes every object whose key starts with <paramref name="folder"/>, which ends with a slash; none is fine too.</summary>
    Task DeleteFolderAsync(string folder, CancellationToken cancellationToken);

    /// <summary>Stores a small object the service writes itself (e.g. a dataset manifest); replaces any old one.</summary>
    Task PutAsync(string key, byte[] content, string contentType, CancellationToken cancellationToken);
}

/// <summary>Port for the events catalog publishes (outbox adapter in Infrastructure).</summary>
public interface ICatalogEvents
{
    void ImageUploaded(Domain.DatasetImage image);

    /// <summary>Every photo is checked; training may use the dataset.</summary>
    /// <param name="labeledImageCount">New photos the owner earns a discount for.</param>
    /// <param name="checkedBy">Boxes each annotator checked, only for information; empty when all photos came from the catalogue.</param>
    void DatasetReady(
        Domain.Dataset dataset, IReadOnlyList<Domain.ObjectClass> classes, int imageCount, int labeledImageCount, int annotationCount, string manifestKey, IReadOnlyDictionary<Guid, int> checkedBy, DateTimeOffset approvedAt);

    /// <summary>The dataset is not being checked any more, and annotators earn for what they have decided.</summary>
    /// <param name="checkedBy">For each annotator the boxes on accepted photos and one for each refused photo.</param>
    void PhotosChecked(Domain.Dataset dataset, IReadOnlyDictionary<Guid, int> checkedBy, DateTimeOffset checkedAt);

    /// <summary>The catalogue has photos of a thing somebody wanted.</summary>
    void WantedThingCollected(Domain.Dataset wanted, Domain.ObjectClass thing, DateTimeOffset collectedAt);

    /// <summary>A personal item is ready; devices use its cleaned photos as references.</summary>
    void PersonalItemReady(Domain.Dataset item, Domain.ObjectClass itemClass, IReadOnlyList<string> photoKeys, DateTimeOffset readyAt);

    /// <summary>A personal item was reopened; new packages leave it out until it is ready again.</summary>
    void PersonalItemRemoved(Domain.Dataset item, DateTimeOffset removedAt);

    /// <summary>A dataset or a personal item is gone for good; models and packages made of it go too.</summary>
    void DatasetDeleted(Domain.Dataset dataset, DateTimeOffset deletedAt);
}
