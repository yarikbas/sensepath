using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>A photo of a dataset with the boxes drawn on it, for checking and export.</summary>
public sealed record ReviewedImage(DatasetImage Image, Uri? DownloadUrl, IReadOnlyList<Annotation> Boxes);

/// <summary>How many of the owner's photos an annotator has decided about.</summary>
public sealed record CheckProgress(int Done, int Total);

public sealed record NewBox(Guid ClassId, double X, double Y, double Width, double Height)
{
    /// <summary>The site does not let anybody draw a box under 1 % of the photo; half of that is left for rounding.</summary>
    internal const double MinSide = 0.005;

    /// <summary>From this share of common area on, two boxes of one class are one thing marked twice.</summary>
    private const double SameThing = 0.9;

    internal bool ShowsSomething => Width >= MinSide && Height >= MinSide;

    internal bool IsSameAs(NewBox other)
    {
        var width = Math.Min(X + Width, other.X + other.Width) - Math.Max(X, other.X);
        var height = Math.Min(Y + Height, other.Y + other.Height) - Math.Max(Y, other.Y);
        var common = Math.Max(width, 0) * Math.Max(height, 0);
        return ClassId == other.ClassId && common >= SameThing * ((Width * Height) + (other.Width * other.Height) - common);
    }
}

/// <summary>
/// From a draft to a dataset a model can learn from. The owner sends it; photos of the catalogue join it; annotators
/// decide about the owner's photos one by one (<see cref="AnnotatorService"/>); then it is Ready and
/// <c>DatasetReady</c> is announced. Without photos of the owner's nobody has to check anything.
/// </summary>
public sealed class CheckingService(ICatalogStore store, IBlobStorage blobs, ReadyDatasets ready, StarterService starter, CatalogService catalog, TimeProvider clock)
{
    public const int MaxBoxesPerPhoto = 500;

    /// <summary>
    /// Boxes and credit of a photo that was labelled elsewhere, instead of those it had. They wait in the draft; an
    /// annotator checks them like any others, also when the photo was checked before with other boxes.
    /// </summary>
    public async Task SaveLabelsAsync(Caller caller, Guid datasetId, Guid imageId, IReadOnlyList<NewBox> boxes, PhotoCredit? credit, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        dataset.AcceptLabels(clock.GetUtcNow());
        var image = await store.FindImageAsync(datasetId, imageId, ct) ?? throw new NotFoundException("Photo not found.");
        if (credit is not null)
        {
            image.AddCredit(credit);
        }

        var before = (await store.AnnotationsOfAsync(datasetId, ct)).Where(b => b.ImageId == imageId).Select(Place).ToHashSet();
        var drawn = await DrawAsync(dataset, image, boxes, ct);
        if (image.Check != PhotoCheck.Waiting && !before.SetEquals(drawn.Select(Place)))
        {
            image.CheckAgain();
        }

        await store.SaveChangesAsync(ct);
    }

    /// <summary>The owner has finished: to the annotators, or straight to Ready when no photo needs checking.</summary>
    /// <param name="publish">The owner agrees that checked photos go to the catalogue. <c>false</c> takes back those that are there.</param>
    public async Task<Dataset> SendAsync(Caller caller, Guid datasetId, bool publish, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        dataset.EnsureCanBeSent();
        var images = await store.ImagesOfAsync(datasetId, ct);
        if (images.Any(i => i.Status == ImageStatus.Uploaded))
        {
            throw new DomainException("PhotosProcessing", "Some photos are still being processed.");
        }

        if (publish)
        {
            await catalog.JoinPublishedClassesAsync(dataset, ct);
        }

        var own = images.Where(i => i.IsUsable).ToList();
        var ownIds = own.Select(i => i.Id).ToHashSet();
        var boxes = (await store.AnnotationsOfAsync(datasetId, ct)).Where(b => ownIds.Contains(b.ImageId)).ToList();
        var (photos, marks) = await starter.PhotosForAsync(dataset, ct);
        var shown = own.Where(i => i.Check == PhotoCheck.Waiting).Select(i => i.ClassId).OfType<Guid>()
            .Concat(boxes.Select(b => b.ClassId))
            .Concat(marks.Select(b => b.ClassId));
        await RequirePhotosAsync(dataset, shown, ct);

        store.AddRange(photos);
        store.AddRange(marks);
        var now = clock.GetUtcNow();
        if (!publish)
        {
            await WithdrawAsync(own, ct);
        }

        if (own.Exists(i => i.Check == PhotoCheck.Waiting))
        {
            dataset.SendToCheck(publish, now);
        }
        else
        {
            dataset.MarkReady(publish, now);
            await CompleteAsync(dataset, [.. own, .. photos], [.. boxes, .. marks], now, ct);
        }

        await store.SaveChangesAsync(ct);
        return dataset;
    }

    /// <summary>The owner takes the dataset back to change it. What was accepted stays accepted.</summary>
    public async Task<Dataset> ReopenAsync(Caller caller, Guid datasetId, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        var wasReady = dataset.Status == DatasetStatus.Ready;
        var now = clock.GetUtcNow();
        dataset.Reopen(now);
        await catalog.SettleChecksAsync(dataset, now, ct);
        if (wasReady)
        {
            await store.RememberRewardedAsync(datasetId, ct);
        }

        await RemoveCataloguePhotosAsync(datasetId, ct);
        await store.SaveChangesAsync(ct);
        return dataset;
    }

    /// <summary>
    /// Everything is checked: published photos join the catalogue, and training hears of the dataset. The dataset has just
    /// become Ready. The caller saves.
    /// </summary>
    internal async Task CompleteAsync(Dataset dataset, IReadOnlyList<DatasetImage> images, IReadOnlyList<Annotation> boxes, DateTimeOffset now, CancellationToken ct)
    {
        if (dataset.PublishesPhotos)
        {
            foreach (var image in images.Where(i => !i.SharesFiles && i.Credit is null))
            {
                image.Publish(now);
            }

            var shown = boxes.Select(b => b.ClassId).ToHashSet();
            foreach (var personal in (await catalog.ClassesOfAsync(dataset, ct)).Where(c => !c.IsLibrary && shown.Contains(c.Id)))
            {
                personal.Publish();
            }
        }

        var own = images.Where(i => i.Credit is null && !i.SharesFiles).ToList();
        var newPhotos = CountNew(own, await store.ApprovedPhotoHashesAsync(dataset.Id, ct));
        var perPhoto = boxes.ToLookup(b => b.ImageId);
        var checkedBy = images
            .Where(i => i is { SharesFiles: false, CheckedById: not null })
            .GroupBy(i => i.CheckedById!.Value)
            .ToDictionary(g => g.Key, g => g.Sum(i => perPhoto[i.Id].Count()));
        await catalog.SettleChecksAsync(dataset, now, ct);
        await ready.AnnounceAsync(dataset, images, boxes, newPhotos, checkedBy, now, ct);
    }

    /// <summary>Owner or admin: the photos with their boxes.</summary>
    public async Task<IReadOnlyList<ReviewedImage>> AnnotatedImagesAsync(Caller caller, Guid datasetId, CancellationToken ct)
    {
        var dataset = await catalog.GetDatasetAsync(caller, datasetId, ct);
        return await WithBoxesAsync(dataset, [.. (await store.ImagesOfAsync(datasetId, ct)).Where(i => i.Check != PhotoCheck.Refused)], ct);
    }

    private async Task<IReadOnlyList<ReviewedImage>> WithBoxesAsync(Dataset dataset, IReadOnlyList<DatasetImage> images, CancellationToken ct)
    {
        var boxes = (await store.AnnotationsOfAsync(dataset.Id, ct)).Where(b => dataset.ClassIds.Contains(b.ClassId)).ToLookup(a => a.ImageId);
        return [.. images
            .Where(i => i.Status == ImageStatus.Processed)
            .Select(i => new ReviewedImage(
                i,
                i.StoredKey is { } key ? blobs.CreateDownloadUrl(key, ImageService.DownloadLinkLifetime) : null,
                [.. boxes[i.Id]]))];
    }

    /// <summary>The owner changed their mind: out of the catalogue and out of every dataset that took them.</summary>
    private async Task WithdrawAsync(IReadOnlyList<DatasetImage> own, CancellationToken ct)
    {
        foreach (var image in own)
        {
            image.Unpublish();
        }

        await store.RemoveCopiesAsync(own, ct);
    }

    /// <summary>Photos that look like none before them, here or in an approved dataset: the same photo earns a discount once.</summary>
    private static int CountNew(IEnumerable<DatasetImage> images, IReadOnlyList<ulong> approved)
    {
        var seen = approved.ToList();
        var count = 0;
        foreach (var image in images)
        {
            if (image.PerceptualHash is { } hash)
            {
                if (seen.Exists(s => DatasetImage.LooksAlike(s, hash)))
                {
                    continue;
                }

                seen.Add(hash);
            }

            count++;
        }

        return count;
    }

    /// <param name="others">Classes that are not in the dataset and may be marked all the same.</param>
    internal async Task<IReadOnlyList<Annotation>> DrawAsync(Dataset dataset, DatasetImage image, IReadOnlyList<NewBox> boxes, CancellationToken ct, IReadOnlyCollection<Guid>? others = null)
    {
        if (boxes.Count > MaxBoxesPerPhoto)
        {
            throw new DomainException("TooManyBoxes", $"A photo can have at most {MaxBoxesPerPhoto} boxes.");
        }

        if (boxes.Any(b => !dataset.ClassIds.Contains(b.ClassId) && others?.Contains(b.ClassId) != true))
        {
            throw new DomainException("UnknownLabel", "A box has a class that is not in this dataset.");
        }

        // A thing marked twice is still one thing: each box counts for the discount and for the model.
        var different = new List<NewBox>();
        foreach (var box in boxes)
        {
            if (!different.Exists(box.IsSameAs))
            {
                different.Add(box);
            }
        }

        IReadOnlyList<Annotation> drawn = [.. different.Select(b => Annotation.Create(dataset.Id, image.Id, b.ClassId, b.X, b.Y, b.Width, b.Height))];
        await store.ReplaceAnnotationsOfAsync(image, drawn, ct);
        return drawn;
    }

    private static (Guid Class, double X, double Y, double Width, double Height) Place(Annotation box) => (box.ClassId, box.X, box.Y, box.Width, box.Height);

    private async Task RequirePhotosAsync(Dataset dataset, IEnumerable<Guid> shown, CancellationToken ct)
    {
        if (await EmptyClassesAsync(dataset, shown, ct) is { Count: > 0 } empty)
        {
            throw new ClassWithoutPhotosException(empty);
        }
    }

    /// <summary>Names of the classes that are not among <paramref name="shown"/>: a model would never find them.</summary>
    internal async Task<IReadOnlyList<string>> EmptyClassesAsync(Dataset dataset, IEnumerable<Guid> shown, CancellationToken ct)
    {
        var found = shown.ToHashSet();
        return [.. (await catalog.ClassesOfAsync(dataset, ct)).Where(c => !found.Contains(c.Id)).Select(c => c.Name)];
    }

    /// <summary>They join again when the dataset is sent, with the classes it has then.</summary>
    internal async Task RemoveCataloguePhotosAsync(Guid datasetId, CancellationToken ct)
    {
        foreach (var image in (await store.ImagesOfAsync(datasetId, ct)).Where(i => i.SharesFiles))
        {
            store.Remove(image);
        }
    }
}
