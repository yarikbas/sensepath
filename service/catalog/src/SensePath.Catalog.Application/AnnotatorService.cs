using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>One photo on an annotator's screen. Whose it is stays unknown to them.</summary>
/// <param name="Classes">Everything the dataset is about: all of it that is on the photo gets a box.</param>
/// <param name="Others">Things of the catalogue that have a box here and are not in the dataset.</param>
public sealed record PhotoToCheck(DatasetImage Image, Uri? DownloadUrl, IReadOnlyList<ObjectClass> Classes, IReadOnlyList<Annotation> Boxes, IReadOnlyList<ObjectClass> Others);

/// <param name="Waiting">Photos of other people that the annotator can get now.</param>
/// <param name="OwnWaiting">The annotator's own photos: somebody else has to check them.</param>
public sealed record CheckSummary(int Waiting, int OwnWaiting, int Accepted, int Refused);

/// <param name="CanChange">The dataset still has undecided photos, so the decision can be taken again.</param>
public sealed record PastDecision(DatasetImage Image, Uri? ThumbnailUrl, IReadOnlyList<string> Classes, bool CanChange);

/// <summary>
/// The work of an annotator: a random photo that waits, boxes around the things on it or a refusal, the next photo.
/// With the last photo of a dataset it becomes Ready by itself, or goes back to its owner when a class is left without photos.
/// </summary>
public sealed class AnnotatorService(ICatalogStore store, IBlobStorage blobs, CatalogService catalog, CheckingService checking, TimeProvider clock)
{
    public const int HistoryPageSize = 24;

    /// <summary>Long enough to draw many boxes; then somebody else may get the photo.</summary>
    public static readonly TimeSpan Hold = TimeSpan.FromMinutes(15);

    public async Task<CheckSummary> SummaryAsync(Caller caller, CancellationToken ct)
    {
        RequireAnnotator(caller);
        return await store.CheckSummaryAsync(caller.UserId, clock.GetUtcNow(), ct);
    }

    /// <summary>
    /// The photo the annotator already has on the screen (after a reload), or a random one that nobody else has.
    /// <c>null</c>: nothing waits.
    /// </summary>
    /// <param name="insteadOf">The annotator does not want this photo; it comes again only if there is no other.</param>
    public async Task<PhotoToCheck?> NextAsync(Caller caller, Guid? insteadOf, CancellationToken ct)
    {
        RequireAnnotator(caller);
        var now = clock.GetUtcNow();
        return await store.TakeWaitingPhotoAsync(caller.UserId, insteadOf, now, now + Hold, ct) is { } id
            ? await ShowAsync((await store.FindImageAsync(id, ct))!, ct)
            : null;
    }

    /// <summary>Everything the catalogue has: what else can be marked on a photo.</summary>
    public async Task<IReadOnlyList<ObjectClass>> CatalogueAsync(Caller caller, CancellationToken ct)
    {
        RequireAnnotator(caller);
        return await store.LibraryClassesAsync(ct);
    }

    /// <summary>A photo the annotator decided about, to decide again.</summary>
    public async Task<PhotoToCheck> PhotoAsync(Caller caller, Guid imageId, CancellationToken ct)
    {
        RequireAnnotator(caller);
        var image = await store.FindImageAsync(imageId, ct);
        if (image is null || image.CheckedById != caller.UserId || (await store.FindDatasetAsync(image.DatasetId, ct))?.Status != DatasetStatus.Labeling)
        {
            throw new NotFoundException("Photo not found.");
        }

        return await ShowAsync(image, ct);
    }

    /// <summary>
    /// The things are on the photo, and these are their boxes. Other things of the catalogue may have boxes too: they
    /// change nothing for the dataset, but people who look for such photos in the catalogue find this one.
    /// </summary>
    public async Task AcceptAsync(Caller caller, Guid imageId, IReadOnlyList<NewBox> boxes, CancellationToken ct)
    {
        RequireBox(boxes.Count > 0);
        var (dataset, image) = await TakenAsync(caller, imageId, ct);
        var others = await store.FindClassesAsync([.. boxes.Select(b => b.ClassId).Except(dataset.ClassIds)], ct);
        var before = (await store.AnnotationsOfAsync(dataset.Id, ct)).Where(a => a.ImageId == image.Id).ToList();
        if (boxes.Any(b => !b.ShowsSomething && !before.Exists(a => a.Width <= NewBox.MinSide || a.Height <= NewBox.MinSide)))
        {
            throw new DomainException("InvalidBox", "The box is too small to show a thing.");
        }

        image.Accept(caller.UserId, clock.GetUtcNow());
        await checking.DrawAsync(dataset, image, boxes, ct, [.. others.Where(c => c.IsLibrary).Select(c => c.Id)]);
        RequireBox(boxes.Any(b => dataset.ClassIds.Contains(b.ClassId)));
        await store.SaveChangesAsync(ct);
        await FinishAsync(dataset, ct);
    }

    public async Task RefuseAsync(Caller caller, Guid imageId, PhotoRefusal reason, string? note, CancellationToken ct)
    {
        var (dataset, image) = await TakenAsync(caller, imageId, ct);
        image.Refuse(reason, note, caller.UserId, clock.GetUtcNow());
        await store.ReplaceAnnotationsOfAsync(image, [], ct);
        await store.SaveChangesAsync(ct);
        await FinishAsync(dataset, ct);
    }

    public async Task<Page<PastDecision>> HistoryAsync(Caller caller, int page, CancellationToken ct)
    {
        RequireAnnotator(caller);
        var found = await store.DecisionsOfAsync(caller.UserId, page, HistoryPageSize, ct);
        return new Page<PastDecision>([.. found.Items.Select(d => new PastDecision(
            d.Image,
            // Nobody has to look at an offensive photo twice.
            d.Image is { ThumbnailKey: { } key, Refusal: not PhotoRefusal.Unsuitable } ? blobs.CreateDownloadUrl(key, ImageService.DownloadLinkLifetime) : null,
            d.Classes,
            d.Status == DatasetStatus.Labeling))], found.Total);
    }

    /// <summary>
    /// "Мобілка" is a phone: the class gets its proper name in the whole dataset of the photo. If the catalogue or the
    /// owner has a class of that name, it is taken; otherwise a new one is made for the owner.
    /// </summary>
    public async Task<ObjectClass> CorrectClassAsync(Caller caller, Guid imageId, Guid classId, string key, string name, CancellationToken ct)
    {
        var (dataset, _) = await TakenAsync(caller, imageId, ct);
        var wrong = dataset.ClassIds.Contains(classId) ? await store.FindClassAsync(classId, ct) : null;
        if (wrong is null)
        {
            throw new NotFoundException("Class not found.");
        }

        if (wrong.IsLibrary)
        {
            throw new DomainException("LibraryClass", "Classes of the catalogue keep their names.");
        }

        var now = clock.GetUtcNow();
        var wanted = ObjectClass.CreatePersonal(dataset.OwnerId, key, name, now);
        var known = await store.VisibleClassesAsync(dataset.OwnerId, ct);
        var right = known.FirstOrDefault(c => string.Equals(c.Name, wanted.Name, StringComparison.OrdinalIgnoreCase))
            ?? known.FirstOrDefault(c => c.Key == wanted.Key);
        if (right is null)
        {
            right = wanted;
            store.Add(right);
        }

        if (right.Id == classId)
        {
            wrong.Rename(name); // only the spelling was wrong
            await store.SaveChangesAsync(ct);
        }
        else
        {
            await catalog.ReplaceClassAsync(dataset, wrong, right, ct);
        }

        await store.CommitAsync(ct);
        return right;
    }

    /// <summary>With the last decision the dataset is done. The lock lets only one of two last decisions get here first.</summary>
    private async Task FinishAsync(Dataset dataset, CancellationToken ct)
    {
        var images = await store.ImagesOfAsync(dataset.Id, ct);
        if (images.Any(i => i is { SharesFiles: false, Status: ImageStatus.Processed, Check: PhotoCheck.Waiting }))
        {
            await store.CommitAsync(ct);
            return;
        }

        var now = clock.GetUtcNow();
        var boxes = await store.AnnotationsOfAsync(dataset.Id, ct);
        if (await checking.EmptyClassesAsync(dataset, boxes.Select(b => b.ClassId), ct) is { Count: > 0 } empty)
        {
            dataset.Return(empty, now);
            await catalog.SettleChecksAsync(dataset, now, ct);
            await checking.RemoveCataloguePhotosAsync(dataset.Id, ct);
        }
        else
        {
            if (dataset.PublishesPhotos)
            {
                await catalog.JoinPublishedClassesAsync(dataset, ct);
                boxes = await store.AnnotationsOfAsync(dataset.Id, ct);
            }

            dataset.Approve(now);
            await checking.CompleteAsync(dataset, [.. images.Where(i => i.IsUsable)], boxes, now, ct);
        }

        await store.SaveChangesAsync(ct);
        await store.CommitAsync(ct);
    }

    /// <summary>Locks the dataset of the photo, so that decisions about it come one after another.</summary>
    private async Task<(Dataset Dataset, DatasetImage Image)> TakenAsync(Caller caller, Guid imageId, CancellationToken ct)
    {
        RequireAnnotator(caller);
        await store.LockDatasetOfAsync(imageId, ct);
        var image = await store.FindImageAsync(imageId, ct);
        var dataset = image is null ? null : await store.FindDatasetAsync(image.DatasetId, ct);
        if (image is null || dataset is null || (dataset.Status == DatasetStatus.Draft && image.Check == PhotoCheck.Waiting))
        {
            throw new DomainException("PhotoTakenBack", "The owner of the photo took it back.");
        }

        if (dataset is not { Status: DatasetStatus.Labeling, Kind: DatasetKind.Training } || (image.Check != PhotoCheck.Waiting && image.CheckedById != caller.UserId))
        {
            throw new DomainException("PhotoTaken", "Another annotator has decided about this photo.");
        }

        if (dataset.OwnerId == caller.UserId)
        {
            throw new ForbiddenException("Somebody else has to check your photos.");
        }

        return (dataset, image);
    }

    private async Task<PhotoToCheck> ShowAsync(DatasetImage image, CancellationToken ct)
    {
        var dataset = (await store.FindDatasetAsync(image.DatasetId, ct))!;
        var boxes = (await store.AnnotationsOfAsync(dataset.Id, ct)).Where(b => b.ImageId == image.Id).ToList();
        var others = await store.FindClassesAsync([.. boxes.Select(b => b.ClassId).Except(dataset.ClassIds)], ct);
        var url = image.StoredKey is { } key ? blobs.CreateDownloadUrl(key, ImageService.DownloadLinkLifetime) : null;
        return new PhotoToCheck(image, url, await catalog.ClassesOfAsync(dataset, ct), boxes, others);
    }

    private static void RequireBox(bool has)
    {
        if (!has)
        {
            throw new DomainException("NoBoxes", "Draw a box around the thing, or refuse the photo.");
        }
    }

    private static void RequireAnnotator(Caller caller)
    {
        if (!caller.IsAnnotator)
        {
            throw new ForbiddenException("Only annotators check other people's photos.");
        }
    }
}
