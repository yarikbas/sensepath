using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <param name="Photos">Photos that show at least one object of the class.</param>
/// <param name="PreviewUrl">A small photo where the class is easy to see.</param>
public sealed record StarterClassSummary(ObjectClass Class, int Photos, Uri? PreviewUrl);

public sealed record StarterSummary(Dataset Dataset, int Photos, IReadOnlyList<StarterClassSummary> Classes);

public sealed record CreditedPhoto(StarterPhoto Photo, Uri? ThumbnailUrl, IReadOnlyList<Guid> ClassIds);

/// <summary>
/// The catalogue: the ready-made dataset and the checked photos people published. Everybody looks at it and takes its
/// photos into their own datasets.
/// </summary>
public sealed class StarterService(IStarterContent source, ICatalogStore store, IBlobStorage blobs, CatalogService catalog, TimeProvider clock)
{
    public async Task<StarterSummary> SummaryAsync(CancellationToken ct)
    {
        var (dataset, images, boxes) = await LoadAsync(ct);
        var byId = images.ToDictionary(i => i.Id);
        var perPhoto = boxes.ToLookup(b => b.ImageId);
        var shown = await store.FindClassesAsync([.. boxes.Select(b => b.ClassId).Concat(dataset.ClassIds).Distinct()], ct);
        var classes = shown.Where(c => c.IsLibrary).OrderBy(c => c.Name, StringComparer.CurrentCulture).Select(c =>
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
    /// The catalogue's photos of the library classes in <paramref name="dataset"/>, with the boxes of those classes. The
    /// files are not copied, only pointed at. Nothing is saved yet.
    /// </summary>
    public async Task<(IReadOnlyList<DatasetImage> Photos, IReadOnlyList<Annotation> Boxes)> PhotosForAsync(Dataset dataset, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        if (!(await catalog.ClassesOfAsync(dataset, ct)).Any(c => c.IsLibrary))
        {
            return ([], []);
        }

        var (starter, images, boxes) = await LoadAsync(ct);
        if (starter.Status != DatasetStatus.Ready)
        {
            throw new DomainException("StarterNotReady", "The catalogue is still being prepared.");
        }

        var now = clock.GetUtcNow();
        var perPhoto = boxes.Where(b => dataset.ClassIds.Contains(b.ClassId)).ToLookup(b => b.ImageId);
        var photos = new List<DatasetImage>();
        var marks = new List<Annotation>();
        foreach (var image in images.Where(i => i.DatasetId != dataset.Id && perPhoto.Contains(i.Id)))
        {
            var photo = DatasetImage.CopyFromCatalogue(image, dataset, now);
            photos.Add(photo);
            marks.AddRange(perPhoto[image.Id].Select(b => Annotation.Create(dataset.Id, photo.Id, b.ClassId, b.X, b.Y, b.Width, b.Height)));
        }

        return (photos, marks);
    }

    private async Task<(Dataset Dataset, IReadOnlyList<DatasetImage> Images, IReadOnlyList<Annotation> Boxes)> LoadAsync(CancellationToken ct)
    {
        var dataset = source.Content is { } content ? await store.FindDatasetAsync(content.Id, ct) : null;
        if (dataset is null)
        {
            throw new NotFoundException("There is no ready-made dataset here.");
        }

        var images = (await store.ImagesOfAsync(dataset.Id, ct)).Where(i => i.Status == ImageStatus.Processed);
        var (published, marks) = await store.PublishedAsync(ct);
        return (dataset, [.. images, .. published], [.. await store.AnnotationsOfAsync(dataset.Id, ct), .. marks]);
    }

    private Uri? Thumbnail(DatasetImage image) =>
        image.ThumbnailKey is { } key ? blobs.CreateDownloadUrl(key, ImageService.DownloadLinkLifetime) : null;
}
