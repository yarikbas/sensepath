using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

public sealed record StartedUpload(DatasetImage Image, Uri UploadUrl, DateTimeOffset ExpiresAt);

public sealed record ImageWithLink(DatasetImage Image, Uri? DownloadUrl, Uri? ThumbnailUrl);

/// <summary>
/// Photo upload in two steps: (1) catalog records the photo and returns a signed upload link;
/// (2) after the browser has uploaded, catalog checks the file in storage, marks it uploaded and
/// announces <c>ImageUploaded</c> (in the same transaction, through the outbox) for media to process.
/// </summary>
public sealed class ImageService(ICatalogStore store, IBlobStorage blobs, ICatalogEvents events, CatalogService catalog, TimeProvider clock)
{
    public static readonly TimeSpan UploadLinkLifetime = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan DownloadLinkLifetime = TimeSpan.FromMinutes(10);

    public Task<DateTimeOffset?> ConsentAsync(Caller caller, CancellationToken ct) => store.PhotoConsentAsync(caller.UserId, ct);

    public async Task<DateTimeOffset?> GiveConsentAsync(Caller caller, CancellationToken ct)
    {
        await store.AddPhotoConsentAsync(new PhotoConsent(caller.UserId, clock.GetUtcNow()), ct);
        return await ConsentAsync(caller, ct);
    }

    public async Task<StartedUpload> StartUploadAsync(Caller caller, Guid datasetId, string contentType, string? fileName, Guid? classId, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        if (await ConsentAsync(caller, ct) is null)
        {
            throw new DomainException("ConsentRequired", "Agree to the processing of your photos first.");
        }

        var now = clock.GetUtcNow();
        var image = DatasetImage.Start(dataset, contentType, fileName, now, classId);
        store.Add(image);
        await store.SaveChangesAsync(ct);
        return new StartedUpload(image, blobs.CreateUploadUrl(image.ObjectKey, image.ContentType, UploadLinkLifetime), now + UploadLinkLifetime);
    }

    public async Task<DatasetImage> CompleteUploadAsync(Caller caller, Guid datasetId, Guid imageId, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        var image = await OwnImageAsync(caller, datasetId, imageId, ct);
        if (image.Status != ImageStatus.AwaitingUpload)
        {
            return image; // a retried or late request changes nothing: the upload link still works for a while
        }

        var stored = await blobs.GetInfoAsync(image.ObjectKey, ct)
            ?? throw new DomainException("UploadMissing", "The file has not been uploaded yet.");
        try
        {
            var now = clock.GetUtcNow();
            dataset.AddPhoto(now);
            image.MarkUploaded(stored.SizeBytes, now);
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
            .Where(i => i.Status != ImageStatus.AwaitingUpload)
            .Select(i => new ImageWithLink(
                i,
                i.StoredKey is { } key ? blobs.CreateDownloadUrl(key, DownloadLinkLifetime) : null,
                i.ThumbnailKey is { } thumb ? blobs.CreateDownloadUrl(thumb, DownloadLinkLifetime) : null))];
    }

    /// <summary>A link to one small photo of each dataset that has any. Ask only for what the caller may see.</summary>
    public async Task<IReadOnlyDictionary<Guid, Uri>> CoversAsync(IReadOnlyList<Dataset> datasets, CancellationToken ct) =>
        (await store.CoverKeysAsync([.. datasets.Select(d => d.Id)], ct)).ToDictionary(c => c.Key, c => blobs.CreateDownloadUrl(c.Value, DownloadLinkLifetime));

    public async Task DeleteAsync(Caller caller, Guid datasetId, Guid imageId, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        if (dataset.Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "Photos can be removed only from a draft dataset.");
        }

        var image = await OwnImageAsync(caller, datasetId, imageId, ct);
        await catalog.RemovePhotosAsync([image], clock.GetUtcNow(), ct);
        var rest = (await store.ImagesOfAsync(datasetId, ct)).Where(i => i.Id != imageId).ToList();
        foreach (var copy in rest.Where(i => i.DuplicateOfId == imageId))
        {
            copy.FindOriginal(rest);
        }

        await store.SaveChangesAsync(ct);
    }

    /// <summary>
    /// media cleaned the photo. Runs inside the inbox transaction (no SaveChanges here). A result for
    /// a photo that was deleted or given up in the meantime removes the files media wrote afterwards.
    /// </summary>
    public async Task ApplyProcessedAsync(Guid datasetId, Guid imageId, ProcessedPhoto result, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(result);
        var now = clock.GetUtcNow();
        var image = await store.FindImageAsync(datasetId, imageId, ct);
        if (image is null or { Status: ImageStatus.Rejected })
        {
            store.AddRange([Leftover.Of(result.CleanKey, now), Leftover.Of(result.ThumbnailKey, now)]);
            return;
        }

        if (image.MarkProcessed(result, now))
        {
            ForgetUpload(image);
            image.FindOriginal(await store.ImagesOfAsync(datasetId, ct));
        }
    }

    public async Task ApplyRejectedAsync(Guid datasetId, Guid imageId, PhotoRejection reason, CancellationToken ct)
    {
        var image = await store.FindImageAsync(datasetId, imageId, ct);
        if (image is not null && image.MarkRejected(reason, clock.GetUtcNow()))
        {
            ForgetUpload(image);
        }
    }

    /// <summary>media deletes the upload itself, but the upload link still works and could bring the file back.</summary>
    private void ForgetUpload(DatasetImage image) =>
        store.AddRange([Leftover.Of(image.ObjectKey, image.UploadCanComeBackUntil)]);

    private async Task<DatasetImage> OwnImageAsync(Caller caller, Guid datasetId, Guid imageId, CancellationToken ct)
    {
        await catalog.OwnDatasetAsync(caller, datasetId, ct);
        return await store.FindImageAsync(datasetId, imageId, ct) ?? throw new NotFoundException("Photo not found.");
    }
}
