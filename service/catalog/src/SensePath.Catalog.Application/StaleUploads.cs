using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>
/// An upload that media has not cleaned still shows faces and carries the place where the photo was taken, so it
/// lives for a day at most: uploads nobody finished are deleted, photos media never answered about are rejected.
/// </summary>
public sealed class StaleUploads(ICatalogStore store, TimeProvider clock)
{
    private static readonly TimeSpan MaxAge = TimeSpan.FromDays(1);

    public async Task CleanAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        foreach (var image in await store.UncleanedImagesAsync(now - MaxAge, ct))
        {
            if (image.Status == ImageStatus.AwaitingUpload)
            {
                store.Remove(image);
            }
            else
            {
                image.MarkRejected(PhotoRejection.NotProcessed, now);
            }

            store.AddRange(image.Leftovers(now));
        }

        await store.SaveChangesAsync(ct);
    }
}
