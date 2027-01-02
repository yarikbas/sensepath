using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <param name="Photos">Photos that show at least one object of the class.</param>
/// <param name="PreviewUrl">A small photo where the class is easy to see.</param>
public sealed record StarterClassSummary(ObjectClass Class, int Photos, Uri? PreviewUrl);

public sealed record StarterSummary(Dataset Dataset, int Photos, IReadOnlyList<StarterClassSummary> Classes);

public sealed record CreditedPhoto(Guid Id, PhotoCredit Credit, Uri? ThumbnailUrl, IReadOnlyList<Guid> ClassIds);

/// <summary>
/// The catalogue: the ready-made dataset, the packs and the checked photos people published. Everybody looks at it and takes its
/// photos into their own datasets.
/// </summary>
public sealed class StarterService(IStarterContent source, ICatalogStore store, IBlobStorage blobs, CatalogService catalog, TimeProvider clock)
{
    public const int CreditsPageSize = 60;

    public async Task<StarterSummary> SummaryAsync(CancellationToken ct)
    {
        var (dataset, images, boxes) = await LoadAsync(ct);
        var byId = images.ToDictionary(i => i.Id);
        var perPhoto = boxes.ToLookup(b => b.ImageId);
        var perClass = boxes.ToLookup(b => b.ClassId);
        var shown = await store.FindClassesAsync([.. boxes.Select(b => b.ClassId).Concat(dataset.ClassIds).Distinct()], ct);
        var classes = shown.Where(c => c.IsLibrary).OrderBy(c => c.Name, StringComparer.CurrentCulture).Select(c =>
        {
            var mine = perClass[c.Id].ToList();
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

    /// <summary>Who took the photos that came ready-made.</summary>
    public async Task<Page<CreditedPhoto>> PhotosAsync(int page, CancellationToken ct)
    {
        var (_, images, boxes) = await LoadAsync(ct);
        var credited = images.Where(i => i.Credit is not null).ToList();
        var classes = boxes.ToLookup(b => b.ImageId, b => b.ClassId);
        return new(
            [.. credited.Skip((page - 1) * CreditsPageSize).Take(CreditsPageSize).Select(i => new CreditedPhoto(i.Id, i.Credit!, Thumbnail(i), [.. classes[i.Id].Distinct()]))],
            credited.Count);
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
        var preparing = (await store.ReadyMadeDatasetsAsync(ct)).Where(d => d.Status != DatasetStatus.Ready);
        if (starter.Status != DatasetStatus.Ready || preparing.Any(d => d.ClassIds.Intersect(dataset.ClassIds).Any()))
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
        var all = await store.ReadyMadeDatasetsAsync(ct);
        if (all.FirstOrDefault(d => d.Id == source.Content?.Id) is not { } dataset)
        {
            throw new NotFoundException("There is no ready-made dataset here.");
        }

        // A pack joins when all of it is in place.
        var (images, boxes) = await store.CleanedAsync([.. all.Where(d => d == dataset || d.Status == DatasetStatus.Ready).Select(d => d.Id)], ct);
        var (published, marks) = await store.PublishedAsync(ct);
        return (dataset, [.. images, .. published], [.. boxes, .. marks]);
    }

    private Uri? Thumbnail(DatasetImage image) =>
        image.ThumbnailKey is { } key ? blobs.CreateDownloadUrl(key, ImageService.DownloadLinkLifetime) : null;
}
