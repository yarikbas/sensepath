using Microsoft.EntityFrameworkCore;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Infrastructure.Persistence;

internal sealed class CatalogStore(CatalogDb db) : ICatalogStore
{
    private const int MaxWanted = 200;

    public async Task<IReadOnlyList<ObjectClass>> VisibleClassesAsync(Guid userId, CancellationToken cancellationToken) =>
        await VisibleTo(userId).OrderBy(c => c.Name).ToListAsync(cancellationToken);

    public Task<bool> ClassKeyTakenAsync(string key, Guid ownerId, CancellationToken cancellationToken) =>
        VisibleTo(ownerId).AnyAsync(c => c.Key == key, cancellationToken);

    public Task<ObjectClass?> FindClassAsync(Guid id, CancellationToken cancellationToken) =>
        db.Classes.FirstOrDefaultAsync(c => c.Id == id, cancellationToken);

    public async Task<IReadOnlyList<ObjectClass>> FindClassesAsync(IReadOnlyCollection<Guid> ids, CancellationToken cancellationToken) =>
        await db.Classes.Where(c => ids.Contains(c.Id)).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<ObjectClass>> LibraryClassesAsync(CancellationToken cancellationToken) =>
        await db.Classes.Where(c => c.OwnerId == null).ToListAsync(cancellationToken);

    public Task<bool> ClassInUseAsync(Guid classId, CancellationToken cancellationToken) =>
        db.Set<DatasetClass>().AnyAsync(dc => dc.ClassId == classId, cancellationToken);

    public Task<Dataset?> FindDatasetAsync(Guid id, CancellationToken cancellationToken) =>
        db.Datasets.FirstOrDefaultAsync(d => d.Id == id, cancellationToken);

    public async Task<IReadOnlyList<Dataset>> DatasetsOfAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Datasets.Where(d => d.OwnerId == ownerId).ToListAsync(cancellationToken);

    public async Task<Page<Dataset>> ListDatasetsAsync(Guid ownerId, IReadOnlyCollection<DatasetKind> kinds, DatasetQuery query, CancellationToken cancellationToken)
    {
        var datasets = db.Datasets.Where(d => d.OwnerId == ownerId && kinds.Contains(d.Kind));
        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var pattern = $"%{EscapeLike(query.Search.Trim())}%";
            datasets = datasets.Where(d => EF.Functions.ILike(d.Name, pattern, "\\"));
        }

        if (query.Status is { } status)
        {
            datasets = datasets.Where(d => d.Status == status);
        }

        var total = await datasets.CountAsync(cancellationToken);
        var sorted = query.Sort switch
        {
            DatasetSort.NameAsc => datasets.OrderBy(d => d.Name),
            DatasetSort.NameDesc => datasets.OrderByDescending(d => d.Name),
            DatasetSort.CreatedAsc => datasets.OrderBy(d => d.CreatedAt),
            DatasetSort.CreatedDesc => datasets.OrderByDescending(d => d.CreatedAt),
            DatasetSort.UpdatedAsc => datasets.OrderBy(d => d.UpdatedAt),
            _ => datasets.OrderByDescending(d => d.UpdatedAt),
        };
        var items = await sorted.ThenBy(d => d.Id)
            .Skip((int)Math.Min((query.Page - 1L) * query.PageSize, int.MaxValue))
            .Take(query.PageSize)
            .ToListAsync(cancellationToken);
        return new Page<Dataset>(items, total);
    }

    public async Task<IReadOnlyList<WantedClass>> WantedClassesAsync(CancellationToken cancellationToken) =>
        await db.Datasets.Where(d => d.Kind == DatasetKind.Wanted)
#pragma warning disable CA1304, CA1311 // the database does it
            .GroupBy(d => d.Name.ToLower())
#pragma warning restore CA1304, CA1311
            .Select(g => new { Name = g.Min(d => d.Name)!, People = g.Select(d => d.OwnerId).Distinct().Count(), Since = g.Min(d => d.CreatedAt) })
            .OrderByDescending(w => w.People).ThenBy(w => w.Since)
            .Take(MaxWanted)
            .Select(w => new WantedClass(w.Name, w.People, w.Since))
            .ToListAsync(cancellationToken);

    public Task<DateTimeOffset?> PhotoConsentAsync(Guid userId, CancellationToken cancellationToken) =>
        db.PhotoConsents.Where(c => c.UserId == userId).Select(c => (DateTimeOffset?)c.GivenAt).SingleOrDefaultAsync(cancellationToken);

    public Task AddPhotoConsentAsync(PhotoConsent consent, CancellationToken cancellationToken) =>
        db.Database.ExecuteSqlAsync(
            $"""INSERT INTO photo_consents ("UserId", "GivenAt") VALUES ({consent.UserId}, {consent.GivenAt}) ON CONFLICT DO NOTHING""",
            cancellationToken);

    public async Task DeletePersonAsync(Guid userId, CancellationToken cancellationToken)
    {
        await db.Classes.Where(c => c.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.PhotoConsents.Where(c => c.UserId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.RewardedPhotos.Where(p => p.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
    }

    public Task<DatasetImage?> FindImageAsync(Guid datasetId, Guid imageId, CancellationToken cancellationToken) =>
        db.Set<DatasetImage>().FirstOrDefaultAsync(i => i.Id == imageId && i.DatasetId == datasetId, cancellationToken);

    public async Task<IReadOnlyList<DatasetImage>> ImagesOfAsync(Guid datasetId, CancellationToken cancellationToken) =>
        await db.Set<DatasetImage>().Where(i => i.DatasetId == datasetId).OrderBy(i => i.CreatedAt).ThenBy(i => i.Id).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<DatasetImage>> UncreditedImagesAsync(IReadOnlyCollection<string> objectKeys, CancellationToken cancellationToken) =>
        await db.Set<DatasetImage>().Where(i => i.SharesFiles && i.Credit == null && objectKeys.Contains(i.ObjectKey)).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<ulong>> ApprovedPhotoHashesAsync(Guid exceptDatasetId, CancellationToken cancellationToken)
    {
        var present = await (from image in db.Set<DatasetImage>()
                             join dataset in db.Datasets on image.DatasetId equals dataset.Id
                             where dataset.Id != exceptDatasetId && dataset.Status == DatasetStatus.Ready && dataset.Kind == DatasetKind.Training && image.PerceptualHash != null
                             select image.PerceptualHash!.Value).ToListAsync(cancellationToken);
        return [.. present, .. await db.RewardedPhotos.Select(p => p.Hash).ToListAsync(cancellationToken)];
    }

    /// <summary>In SQL, because the same photo may be there from an earlier dataset. Photos of the ready-made dataset are never deleted.</summary>
    public Task RememberRewardedAsync(Guid datasetId, CancellationToken cancellationToken) =>
        db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO rewarded_photos ("OwnerId", "Hash")
            SELECT "OwnerId", "PerceptualHash" FROM dataset_images
            WHERE "DatasetId" = {datasetId} AND "PerceptualHash" IS NOT NULL AND NOT "SharesFiles"
            ON CONFLICT DO NOTHING
            """,
            cancellationToken);

    public async Task<IReadOnlyList<Dataset>> TrainingDatasetsAsync(DatasetStatus status, CancellationToken cancellationToken) =>
        await db.Datasets.Where(d => d.Status == status && d.Kind == DatasetKind.Training).OrderBy(d => d.UpdatedAt).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Annotation>> AnnotationsOfAsync(Guid datasetId, CancellationToken cancellationToken) =>
        await db.Set<Annotation>().Where(a => a.DatasetId == datasetId).OrderBy(a => a.Id).ToListAsync(cancellationToken);

    /// <summary>Tracked changes only: the swap is saved together with the dataset in one transaction.</summary>
    public async Task ReplaceAnnotationsAsync(Guid datasetId, IReadOnlyList<Annotation> annotations, CancellationToken cancellationToken)
    {
        db.Set<Annotation>().RemoveRange(await db.Set<Annotation>().Where(a => a.DatasetId == datasetId).ToListAsync(cancellationToken));
        db.Set<Annotation>().AddRange(annotations);
    }

    public void Remove(IEnumerable<Annotation> annotations) => db.Set<Annotation>().RemoveRange(annotations);

    public async Task ReplaceAnnotationsOfAsync(DatasetImage image, IReadOnlyList<Annotation> annotations, CancellationToken cancellationToken)
    {
        db.Set<Annotation>().RemoveRange(await db.Set<Annotation>().Where(a => a.ImageId == image.Id).ToListAsync(cancellationToken));
        db.Set<Annotation>().AddRange(annotations);
    }

    public async Task<IReadOnlyList<DatasetImage>> UncleanedImagesAsync(DateTimeOffset before, CancellationToken cancellationToken) =>
        await db.Set<DatasetImage>()
            .Where(i => (i.Status == ImageStatus.AwaitingUpload && i.CreatedAt < before) || (i.Status == ImageStatus.Uploaded && i.UploadedAt < before))
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Leftover>> DueLeftoversAsync(DateTimeOffset now, int limit, CancellationToken cancellationToken) =>
        await db.Leftovers.AsNoTracking().Where(l => l.NextTryAt <= now).OrderBy(l => l.NextTryAt).Take(limit).ToListAsync(cancellationToken);

    public Task SetNextTryAsync(Leftover leftover, DateTimeOffset? nextTryAt, CancellationToken cancellationToken)
    {
        var row = db.Leftovers.Where(l => l.Id == leftover.Id);
        return nextTryAt is { } at
            ? row.ExecuteUpdateAsync(l => l.SetProperty(x => x.NextTryAt, at), cancellationToken)
            : row.ExecuteDeleteAsync(cancellationToken);
    }

    public void AddRange(IEnumerable<Leftover> leftovers) => db.Leftovers.AddRange(leftovers);

    public void Add(DatasetImage image) => db.Set<DatasetImage>().Add(image);

    public void AddRange(IEnumerable<DatasetImage> images) => db.Set<DatasetImage>().AddRange(images);

    public void Remove(DatasetImage image) => db.Set<DatasetImage>().Remove(image);

    public void Add(ObjectClass objectClass) => db.Classes.Add(objectClass);

    public void Remove(ObjectClass objectClass) => db.Classes.Remove(objectClass);

    public void Add(Dataset dataset) => db.Datasets.Add(dataset);

    public void Remove(Dataset dataset) => db.Datasets.Remove(dataset);

    public Task SaveChangesAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);

    /// <summary>A library class that has left the ready-made dataset has no photos to offer: only datasets that use it still show it.</summary>
    private IQueryable<ObjectClass> VisibleTo(Guid userId) =>
        db.Classes.Where(c => c.OwnerId == userId
            || (c.OwnerId == null && db.Datasets.Any(d =>
                (d.OwnerId == StarterLibrary.OwnerId || d.OwnerId == userId) && d.Classes.Any(used => used.ClassId == c.Id))));

    private static string EscapeLike(string text) =>
        text.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal);

    public async Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var counters = new Dictionary<string, long>(StringComparer.Ordinal)
        {
            ["datasets"] = await db.Datasets.CountAsync(cancellationToken),
            ["readyDatasets"] = await db.Datasets.CountAsync(d => d.Status == DatasetStatus.Ready, cancellationToken),
            ["images"] = await db.Set<DatasetImage>().CountAsync(i => i.Status == ImageStatus.Processed, cancellationToken),
            ["annotations"] = await db.Set<Annotation>().CountAsync(cancellationToken),
            ["classes"] = await db.Classes.CountAsync(cancellationToken),
        };
        var uploads = await db.Set<DatasetImage>().Where(i => i.UploadedAt >= since).Select(i => i.UploadedAt!.Value).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["uploads"] = [.. uploads.Select(u => (u, 1L))],
        });
    }
}
