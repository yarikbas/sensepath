using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

public sealed record StartedUpload(DatasetImage Image, Uri UploadUrl, DateTimeOffset ExpiresAt);

public sealed record ImageWithLink(DatasetImage Image, Uri DownloadUrl);

/// <summary>
/// Photo upload in two steps: (1) catalog records the photo and returns a signed upload link;
/// (2) after the browser has uploaded, catalog checks the file in storage, marks it uploaded and
/// announces <c>ImageUploaded</c> (in the same transaction, through the outbox) for media to process.
/// </summary>
public sealed class ImageService(ICatalogStore store, IBlobStorage blobs, ICatalogEvents events, CatalogService catalog, TimeProvider clock)
{
    public static readonly TimeSpan UploadLinkLifetime = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan DownloadLinkLifetime = TimeSpan.FromMinutes(10);

    public async Task<StartedUpload> StartUploadAsync(Caller caller, Guid datasetId, string contentType, string? fileName, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        var now = clock.GetUtcNow();
        var image = DatasetImage.Start(dataset, contentType, fileName, now);
        store.Add(image);
        await store.SaveChangesAsync(ct);
        return new StartedUpload(image, blobs.CreateUploadUrl(image.ObjectKey, image.ContentType, UploadLinkLifetime), now + UploadLinkLifetime);
    }

    public async Task<DatasetImage> CompleteUploadAsync(Caller caller, Guid datasetId, Guid imageId, CancellationToken ct)
    {
        var image = await OwnImageAsync(caller, datasetId, imageId, ct);
        if (image.Status == ImageStatus.Uploaded)
        {
            return image; // a retried request changes nothing
        }

        var stored = await blobs.GetInfoAsync(image.ObjectKey, ct)
            ?? throw new DomainException("UploadMissing", "The file has not been uploaded yet.");
        try
        {
            image.MarkUploaded(stored.SizeBytes, clock.GetUtcNow());
        }
        catch (DomainException)
        {
            await blobs.DeleteAsync(image.ObjectKey, ct);
            throw;
        }

        events.ImageUploaded(image);
        await store.SaveChangesAsync(ct);
        return image;
    }

    public async Task<IReadOnlyList<ImageWithLink>> ListAsync(Caller caller, Guid datasetId, CancellationToken ct)
    {
        await catalog.GetDatasetAsync(caller, datasetId, ct);
        var images = await store.ImagesOfAsync(datasetId, ct);
        return [.. images
            .Where(i => i.Status == ImageStatus.Uploaded)
            .Select(i => new ImageWithLink(i, blobs.CreateDownloadUrl(i.ObjectKey, DownloadLinkLifetime)))];
    }

    public async Task DeleteAsync(Caller caller, Guid datasetId, Guid imageId, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        if (dataset.Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "Photos can be removed only from a draft dataset.");
        }

        var image = await OwnImageAsync(caller, datasetId, imageId, ct);
        store.Remove(image);
        await store.SaveChangesAsync(ct);
        await blobs.DeleteAsync(image.ObjectKey, ct);
    }

    private async Task<DatasetImage> OwnImageAsync(Caller caller, Guid datasetId, Guid imageId, CancellationToken ct)
    {
        await catalog.OwnDatasetAsync(caller, datasetId, ct);
        return await store.FindImageAsync(datasetId, imageId, ct) ?? throw new NotFoundException("Photo not found.");
    }
}
