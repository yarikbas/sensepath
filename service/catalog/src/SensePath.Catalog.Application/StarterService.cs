using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <param name="Photos">Photos that show at least one object of the class.</param>
/// <param name="PreviewUrl">A small photo where the class is easy to see.</param>
public sealed record StarterClassSummary(ObjectClass Class, int Photos, Uri? PreviewUrl);

public sealed record StarterSummary(Dataset Dataset, int Photos, IReadOnlyList<StarterClassSummary> Classes);

public sealed record CreditedPhoto(StarterPhoto Photo, Uri? ThumbnailUrl, IReadOnlyList<Guid> ClassIds);

/// <summary>What people do with the ready-made dataset: look at it and take a copy, whole or only some classes.</summary>
public sealed class StarterService(IStarterContent source, ICatalogStore store, IBlobStorage blobs, ReadyDatasets ready, CatalogService catalog, TimeProvider clock)
{
    public async Task<StarterSummary> SummaryAsync(CancellationToken ct)
    {
        var (dataset, images, boxes) = await LoadAsync(ct);
        var byId = images.ToDictionary(i => i.Id);
        var perPhoto = boxes.ToLookup(b => b.ImageId);
        var classes = (await catalog.ClassesOfAsync(dataset, ct)).Select(c =>
        {
            var mine = boxes.Where(b => b.ClassId == c.Id).ToList();
            // The clearest preview: nothing blurred or marked besides it, and the object is big but not cut off.
            var best = mine
                .OrderByDescending(b => byId[b.ImageId].FacesBlurred is null or 0)
                .ThenByDescending(b => perPhoto[b.ImageId].Count() == 1)
                .ThenBy(b => Math.Abs((b.Width * b.Height) - 0.45))
                .ThenBy(b => b.ImageId)
                .FirstOrDefault();
            return new StarterClassSummary(c, mine.Select(b => b.ImageId).Distinct().Count(), best is null ? null : Thumbnail(byId[best.ImageId]));
        });
        return new StarterSummary(dataset, images.Count, [.. classes]);
    }

    public async Task<IReadOnlyList<CreditedPhoto>> PhotosAsync(CancellationToken ct)
    {
        var (_, images, boxes) = await LoadAsync(ct);
        var byId = images.ToDictionary(i => i.Id);
        var classes = boxes.ToLookup(b => b.ImageId, b => b.ClassId);
        return [.. source.Content!.Photos
            .Where(p => byId.ContainsKey(p.Id))
            .Select(p => new CreditedPhoto(p, Thumbnail(byId[p.Id]), [.. classes[p.Id].Distinct()]))];
    }

    /// <summary>
    /// The caller's own dataset with the photos and boxes of the chosen classes, ready for training. The files are
    /// not copied, only pointed at. Ready-made photos earn nobody a discount.
    /// </summary>
    public async Task<Dataset> CopyAsync(Caller caller, string name, IReadOnlyCollection<Guid> classIds, CancellationToken ct)
    {
        var (starter, images, boxes) = await LoadAsync(ct);
        var chosen = classIds.ToHashSet();
        var classes = await store.FindClassesAsync(chosen, ct);
        if (classes.Count != chosen.Count)
        {
            throw new DomainException("ClassNotFound", "One of the classes does not exist.");
        }

        var now = clock.GetUtcNow();
        var copy = Dataset.CopyStarter(starter, caller.UserId, name, classes, now);
        var perPhoto = boxes.Where(b => chosen.Contains(b.ClassId)).ToLookup(b => b.ImageId);
        var photos = new List<DatasetImage>();
        var marks = new List<Annotation>();
        foreach (var image in images.Where(i => perPhoto.Contains(i.Id)))
        {
            var photo = DatasetImage.CopyStarter(image, copy, now);
            photos.Add(photo);
            marks.AddRange(perPhoto[image.Id].Select(b => Annotation.Create(copy.Id, photo.Id, b.ClassId, b.X, b.Y, b.Width, b.Height)));
        }

        store.Add(copy);
        store.AddRange(photos);
        await store.ReplaceAnnotationsAsync(copy.Id, marks, ct);
        await ready.AnnounceAsync(copy, photos, marks, newPhotos: 0, approvedBy: null, now, ct);
        await store.SaveChangesAsync(ct);
        return copy;
    }

    private async Task<(Dataset Dataset, IReadOnlyList<DatasetImage> Images, IReadOnlyList<Annotation> Boxes)> LoadAsync(CancellationToken ct)
    {
        var dataset = source.Content is { } content ? await store.FindDatasetAsync(content.Id, ct) : null;
        if (dataset is null)
        {
            throw new NotFoundException("There is no ready-made dataset here.");
        }

        var images = (await store.ImagesOfAsync(dataset.Id, ct)).Where(i => i.Status == ImageStatus.Processed).ToList();
        return (dataset, images, await store.AnnotationsOfAsync(dataset.Id, ct));
    }

    private Uri? Thumbnail(DatasetImage image) =>
        image.ThumbnailKey is { } key ? blobs.CreateDownloadUrl(key, ImageService.DownloadLinkLifetime) : null;
}
