using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

public sealed record LabelingProgress(Uri ProjectUrl, int Done, int Total);


/// <summary>A photo of a dataset with the boxes drawn on it, for review.</summary>
public sealed record ReviewedImage(DatasetImage Image, Uri? DownloadUrl, IReadOnlyList<Annotation> Boxes);

/// <summary>
/// Labeling and review: Draft → Labeling (project in the labeling tool) → InReview (labels copied
/// into catalog) → Ready (admin approved; <c>DatasetReady</c> announced) or back to Labeling with a note.
/// </summary>
public sealed class LabelingService(ICatalogStore store, ILabelingTool tool, IBlobStorage blobs, ICatalogEvents events, CatalogService catalog, TimeProvider clock)
{
    public async Task<LabelingProgress> StartAsync(Caller caller, Guid datasetId, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        var images = await store.ImagesOfAsync(datasetId, ct);
        var usable = Usable(images);
        dataset.EnsureCanStartLabeling(usable.Count, images.Count(i => i.Status == ImageStatus.Uploaded));

        var classes = await catalog.ClassesOfAsync(dataset, ct);
        var projectId = await tool.CreateProjectAsync(dataset.Name, [.. classes.Select(c => new LabelClass(c.Key, c.Name))], ct);
        try
        {
            await tool.AddImagesAsync(projectId, ToLabel(usable), ct);
            dataset.StartLabeling(projectId, clock.GetUtcNow());
            await store.SaveChangesAsync(ct);
        }
        catch
        {
            // No half-made project stays behind; the dataset is still a draft and can try again.
            await tool.DeleteProjectAsync(projectId, CancellationToken.None);
            throw;
        }

        return new LabelingProgress(tool.ProjectUrl(projectId), 0, usable.Count);
    }

    /// <summary>Owner or admin: where to label and how far it has got.</summary>
    public async Task<LabelingProgress> ProgressAsync(Caller caller, Guid datasetId, CancellationToken ct)
    {
        var dataset = await catalog.GetDatasetAsync(caller, datasetId, ct);
        var projectId = dataset.LabelingProjectId ?? throw new DomainException("NotLabeling", "Labeling has not started.");
        var labels = await tool.GetLabelsAsync(projectId, ct);
        return new LabelingProgress(tool.ProjectUrl(projectId), labels.Count(l => l.Done), labels.Count);
    }

    /// <summary>
    /// Copies the labels into catalog and hands the dataset to an admin. Every photo must be submitted
    /// in the labeling tool first. Boxes of a class the dataset does not have are refused.
    /// </summary>
    public async Task SubmitAsync(Caller caller, Guid datasetId, CancellationToken ct)
    {
        var dataset = await catalog.OwnDatasetAsync(caller, datasetId, ct);
        if (dataset.Status != DatasetStatus.Labeling)
        {
            throw new DomainException("WrongStatus", "The dataset is not being labeled.");
        }

        var photos = Usable(await store.ImagesOfAsync(datasetId, ct));
        var labels = await tool.GetLabelsAsync(dataset.LabelingProjectId!, ct);
        if (labels.Count == 0)
        {
            // Somebody deleted every task in the tool: send the photos again rather than call it finished.
            await tool.AddImagesAsync(dataset.LabelingProjectId!, ToLabel(photos), ct);
            throw new LabelingIncompleteException(0, photos.Count);
        }

        var done = labels.Count(l => l.Done);
        if (done < labels.Count)
        {
            throw new LabelingIncompleteException(done, labels.Count);
        }

        var classes = (await catalog.ClassesOfAsync(dataset, ct)).ToDictionary(c => c.Key, c => c.Id);
        var images = photos.Select(i => i.Id).ToHashSet();
        var boxes = new List<Annotation>();
        foreach (var image in labels.Where(l => images.Contains(l.ImageId)))
        {
            foreach (var box in image.Boxes)
            {
                var classId = classes.TryGetValue(box.ClassKey, out var id)
                    ? id
                    : throw new DomainException("UnknownLabel", $"Label '{box.ClassKey}' is not a class of this dataset.");
                boxes.Add(Annotation.Create(datasetId, image.ImageId, classId, box.X, box.Y, box.Width, box.Height));
            }
        }

        if (boxes.Count == 0)
        {
            throw new DomainException("NoBoxes", "Draw at least one box before sending the dataset for review.");
        }

        await store.ReplaceAnnotationsAsync(datasetId, boxes, ct);
        dataset.SubmitForReview(clock.GetUtcNow());
        await store.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<Dataset>> ReviewQueueAsync(Caller caller, CancellationToken ct)
    {
        RequireAdmin(caller);
        return await store.DatasetsInReviewAsync(ct);
    }

    /// <summary>Owner or admin: the labelled photos with their boxes.</summary>
    public async Task<IReadOnlyList<ReviewedImage>> AnnotatedImagesAsync(Caller caller, Guid datasetId, CancellationToken ct)
    {
        await catalog.GetDatasetAsync(caller, datasetId, ct);
        var boxes = (await store.AnnotationsOfAsync(datasetId, ct)).ToLookup(a => a.ImageId);
        var images = await store.ImagesOfAsync(datasetId, ct);
        return [.. images
            .Where(i => i.Status == ImageStatus.Processed)
            .Select(i => new ReviewedImage(
                i,
                i.StoredKey is { } key ? blobs.CreateDownloadUrl(key, ImageService.DownloadLinkLifetime) : null,
                [.. boxes[i.Id]]))];
    }

    public async Task<Dataset> ApproveAsync(Caller caller, Guid datasetId, CancellationToken ct)
    {
        RequireAdmin(caller);
        var dataset = await catalog.GetDatasetAsync(caller, datasetId, ct);
        var now = clock.GetUtcNow();
        dataset.Approve(now);
        var annotations = await store.AnnotationsOfAsync(datasetId, ct);
        var images = (await store.ImagesOfAsync(datasetId, ct)).Where(i => i.Status == ImageStatus.Processed).ToList();
        var classes = (await catalog.ClassesOfAsync(dataset, ct)).OrderBy(c => c.Key, StringComparer.Ordinal).ToList();

        // The manifest goes first: if the commit then fails, a stale file is simply overwritten next time.
        var manifestKey = DatasetManifest.KeyFor(datasetId);
        var manifest = DatasetManifest.Build(dataset, classes, images, annotations);
        await blobs.PutAsync(manifestKey, manifest.ToJson(), "application/json", ct);
        var labeled = annotations.Select(a => a.ImageId).ToHashSet();
        var newPhotos = CountNew(images.Where(i => labeled.Contains(i.Id)), await store.ApprovedPhotoHashesAsync(datasetId, ct));
        events.DatasetReady(dataset, classes, images.Count, newPhotos, annotations.Count, manifestKey, caller.UserId, now);
        await store.SaveChangesAsync(ct);
        return dataset;
    }

    public async Task<Dataset> RejectAsync(Caller caller, Guid datasetId, string note, CancellationToken ct)
    {
        RequireAdmin(caller);
        var dataset = await catalog.GetDatasetAsync(caller, datasetId, ct);
        dataset.Reject(note, clock.GetUtcNow());
        await store.SaveChangesAsync(ct);
        return dataset;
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

    private static List<DatasetImage> Usable(IEnumerable<DatasetImage> images) =>
        [.. images.Where(i => i.Status == ImageStatus.Processed && i.CleanKey is not null)];

    private static List<LabelingImage> ToLabel(IEnumerable<DatasetImage> photos) => [.. photos.Select(i => new LabelingImage(i.Id, i.CleanKey!))];

    private static void RequireAdmin(Caller caller)
    {
        if (!caller.IsAdmin)
        {
            throw new ForbiddenException("Only an admin reviews labels.");
        }
    }
}
