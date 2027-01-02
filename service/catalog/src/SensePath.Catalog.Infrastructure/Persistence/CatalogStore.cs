using Microsoft.EntityFrameworkCore;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Messaging;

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

    public async Task<bool> ClassInUseAsync(Guid classId, CancellationToken cancellationToken) =>
        await db.Set<DatasetClass>().AnyAsync(dc => dc.ClassId == classId, cancellationToken)
        || await db.Set<Annotation>().AnyAsync(a => a.ClassId == classId, cancellationToken);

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
        await db.Datasets.Where(d => d.Kind == DatasetKind.Wanted && d.Status == DatasetStatus.Draft)
#pragma warning disable CA1304, CA1311 // the database does it
            .GroupBy(d => d.Name.ToLower())
#pragma warning restore CA1304, CA1311
            .Select(g => new { Name = g.Min(d => d.Name)!, People = g.Select(d => d.OwnerId).Distinct().Count(), Since = g.Min(d => d.CreatedAt) })
            .OrderByDescending(w => w.People).ThenBy(w => w.Since)
            .Take(MaxWanted)
            .Select(w => new WantedClass(w.Name, w.People, w.Since))
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Dataset>> WantedDatasetsAsync(CancellationToken cancellationToken) =>
        await db.Datasets.Where(d => d.Kind == DatasetKind.Wanted && d.Status == DatasetStatus.Draft).OrderBy(d => d.CreatedAt).ToListAsync(cancellationToken);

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
        await db.Set<DatasetImage>().Where(i => i.HeldById == userId)
            .ExecuteUpdateAsync(i => i.SetProperty(x => x.HeldById, (Guid?)null).SetProperty(x => x.HeldUntil, (DateTimeOffset?)null), cancellationToken);
        await db.Set<DatasetImage>().Where(i => i.CheckedById == userId)
            .ExecuteUpdateAsync(i => i.SetProperty(x => x.CheckedById, (Guid?)null), cancellationToken);
    }

    public Task<DatasetImage?> FindImageAsync(Guid datasetId, Guid imageId, CancellationToken cancellationToken) =>
        db.Set<DatasetImage>().FirstOrDefaultAsync(i => i.Id == imageId && i.DatasetId == datasetId, cancellationToken);

    public Task<DatasetImage?> FindImageAsync(Guid imageId, CancellationToken cancellationToken) =>
        db.Set<DatasetImage>().FirstOrDefaultAsync(i => i.Id == imageId, cancellationToken);

    /// <summary>One statement: two people who ask at the same moment never get the same photo.</summary>
    public async Task<Guid?> TakeWaitingPhotoAsync(Guid annotatorId, Guid? insteadOf, DateTimeOffset now, DateTimeOffset until, CancellationToken cancellationToken)
    {
        var unwanted = insteadOf ?? Guid.Empty;
        var taken = await db.Database.SqlQuery<Guid>(
            $"""
            UPDATE dataset_images SET "HeldById" = {annotatorId}, "HeldUntil" = {until}
            WHERE "Id" = (
                SELECT i."Id" FROM dataset_images i JOIN datasets d ON d."Id" = i."DatasetId"
                WHERE i."Check" = 'Waiting' AND i."Status" = 'Processed' AND NOT i."SharesFiles"
                    AND d."Status" = 'Labeling' AND d."Kind" = 'Training' AND d."OwnerId" <> {annotatorId}
                    AND (i."HeldUntil" IS NULL OR i."HeldUntil" < {now} OR i."HeldById" = {annotatorId})
                ORDER BY i."Id" = {unwanted}, i."HeldById" IS NOT DISTINCT FROM {annotatorId} DESC, random()
                LIMIT 1 FOR UPDATE OF i SKIP LOCKED)
            RETURNING "Id"
            """).ToListAsync(cancellationToken);
        if (taken.Count == 0)
        {
            return null;
        }

        // Only the photo on the screen is held.
        await db.Set<DatasetImage>().Where(i => i.HeldById == annotatorId && i.Id != taken[0])
            .ExecuteUpdateAsync(i => i.SetProperty(x => x.HeldById, (Guid?)null).SetProperty(x => x.HeldUntil, (DateTimeOffset?)null), cancellationToken);
        return taken[0];
    }

    public async Task LockDatasetOfAsync(Guid imageId, CancellationToken cancellationToken)
    {
        await db.Database.BeginTransactionAsync(cancellationToken); // ends with the request if nobody commits
        await db.Database.ExecuteSqlAsync(
            $"""SELECT 1 FROM datasets WHERE "Id" = (SELECT "DatasetId" FROM dataset_images WHERE "Id" = {imageId}) FOR UPDATE""",
            cancellationToken);
    }

    public Task CommitAsync(CancellationToken cancellationToken) => db.Database.CommitTransactionAsync(cancellationToken);

    public async Task<CheckSummary> CheckSummaryAsync(Guid annotatorId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var waiting = from image in db.Set<DatasetImage>()
                      join dataset in db.Datasets on image.DatasetId equals dataset.Id
                      where dataset.Status == DatasetStatus.Labeling && dataset.Kind == DatasetKind.Training
                          && image.Status == ImageStatus.Processed && image.Check == PhotoCheck.Waiting && !image.SharesFiles
                      select new { dataset.OwnerId, Free = image.HeldUntil == null || image.HeldUntil < now || image.HeldById == annotatorId };
        var mine = db.Set<DatasetImage>().Where(i => i.CheckedById == annotatorId);
        return new CheckSummary(
            await waiting.CountAsync(w => w.OwnerId != annotatorId && w.Free, cancellationToken),
            await waiting.CountAsync(w => w.OwnerId == annotatorId, cancellationToken),
            await mine.CountAsync(i => i.Check == PhotoCheck.Accepted, cancellationToken),
            await mine.CountAsync(i => i.Check == PhotoCheck.Refused, cancellationToken));
    }

    public async Task<Page<(DatasetImage Image, DatasetStatus Status, IReadOnlyList<string> Classes)>> DecisionsOfAsync(Guid annotatorId, int page, int pageSize, CancellationToken cancellationToken)
    {
        var mine = db.Set<DatasetImage>().Where(i => i.CheckedById == annotatorId);
        var images = await mine.OrderByDescending(i => i.CheckedAt).ThenBy(i => i.Id)
            .Skip((int)Math.Min((page - 1L) * pageSize, int.MaxValue)).Take(pageSize)
            .Join(db.Datasets, i => i.DatasetId, d => d.Id, (i, d) => new { Image = i, d.Status })
            .ToListAsync(cancellationToken);
        var ids = images.Select(i => i.Image.Id).ToList();
        var boxed = (await db.Set<Annotation>().Where(a => ids.Contains(a.ImageId))
            .Join(db.Classes, a => a.ClassId, c => c.Id, (a, c) => new { a.ImageId, c.Name })
            .Distinct().ToListAsync(cancellationToken)).ToLookup(b => b.ImageId, b => b.Name);
        var named = images.Select(i => i.Image.ClassId).OfType<Guid>().ToList();
        var names = await db.Classes.Where(c => named.Contains(c.Id)).ToDictionaryAsync(c => c.Id, c => c.Name, cancellationToken);
        return new([.. images.OrderByDescending(i => i.Image.CheckedAt).ThenBy(i => i.Image.Id).Select(i => (
            i.Image,
            i.Status,
            (IReadOnlyList<string>)(boxed.Contains(i.Image.Id)
                ? [.. boxed[i.Image.Id].Order(StringComparer.CurrentCulture)]
                : i.Image.ClassId is { } c && names.TryGetValue(c, out var name) ? [name] : [])))],
            await mine.CountAsync(cancellationToken));
    }

    public async Task<(IReadOnlyList<DatasetImage> Images, IReadOnlyList<Annotation> Boxes)> PublishedAsync(CancellationToken cancellationToken)
    {
        var published = db.Set<DatasetImage>().Where(i => i.PublishedAt != null && i.Check == PhotoCheck.Accepted);
        return (
            await published.OrderBy(i => i.PublishedAt).ThenBy(i => i.Id).ToListAsync(cancellationToken),
            await db.Set<Annotation>().Where(a => published.Any(i => i.Id == a.ImageId)).ToListAsync(cancellationToken));
    }

    public async Task<IReadOnlyList<Dataset>> ReadyMadeDatasetsAsync(CancellationToken cancellationToken) =>
        await db.Datasets.Where(d => d.OwnerId == StarterLibrary.OwnerId).OrderBy(d => d.CreatedAt).ThenBy(d => d.Id).ToListAsync(cancellationToken);

    public async Task<(IReadOnlyList<DatasetImage> Images, IReadOnlyList<Annotation> Boxes)> CleanedAsync(IReadOnlyCollection<Guid> datasetIds, CancellationToken cancellationToken) => (
        await db.Set<DatasetImage>().AsNoTracking().Where(i => datasetIds.Contains(i.DatasetId) && i.Status == ImageStatus.Processed)
            .OrderBy(i => i.CreatedAt).ThenBy(i => i.Id).ToListAsync(cancellationToken),
        await db.Set<Annotation>().AsNoTracking().Where(a => datasetIds.Contains(a.DatasetId)).ToListAsync(cancellationToken));

    public async Task RemoveCopiesAsync(IReadOnlyCollection<DatasetImage> originals, CancellationToken cancellationToken)
    {
        var keys = originals.Where(i => !i.SharesFiles).Select(i => i.ObjectKey).ToList();
        if (keys.Count > 0)
        {
            db.RemoveRange(await db.Set<DatasetImage>().Where(i => i.SharesFiles && keys.Contains(i.ObjectKey)).ToListAsync(cancellationToken));
        }
    }

    public async Task<IReadOnlyList<DatasetImage>> ImagesOfAsync(Guid datasetId, CancellationToken cancellationToken) =>
        await db.Set<DatasetImage>().Where(i => i.DatasetId == datasetId).OrderBy(i => i.CreatedAt).ThenBy(i => i.Id).ToListAsync(cancellationToken);

    public async Task<IReadOnlyDictionary<Guid, CheckProgress>> CheckProgressAsync(IReadOnlyCollection<Guid> datasetIds, CancellationToken cancellationToken) =>
        await db.Set<DatasetImage>()
            .Where(i => datasetIds.Contains(i.DatasetId) && i.Status == ImageStatus.Processed && !i.SharesFiles)
            .GroupBy(i => i.DatasetId)
            .Select(g => new { g.Key, Total = g.Count(), Done = g.Count(i => i.Check != PhotoCheck.Waiting) })
            .ToDictionaryAsync(g => g.Key, g => new CheckProgress(g.Done, g.Total), cancellationToken);

    public async Task<IReadOnlyDictionary<Guid, string>> CoverKeysAsync(IReadOnlyCollection<Guid> datasetIds, CancellationToken cancellationToken) =>
        await db.Set<DatasetImage>()
            .Where(i => datasetIds.Contains(i.DatasetId) && i.ThumbnailKey != null && i.Check != PhotoCheck.Refused)
            .GroupBy(i => i.DatasetId)
            .Select(g => g.OrderBy(i => i.CreatedAt).ThenBy(i => i.Id).Select(i => new { i.DatasetId, i.ThumbnailKey }).First())
            .ToDictionaryAsync(i => i.DatasetId, i => i.ThumbnailKey!, cancellationToken);

    public async Task<IReadOnlyList<DatasetImage>> UncreditedImagesAsync(IReadOnlyCollection<string> objectKeys, CancellationToken cancellationToken) =>
        await db.Set<DatasetImage>().Where(i => i.SharesFiles && i.Credit == null && objectKeys.Contains(i.ObjectKey)).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<ulong>> ApprovedPhotoHashesAsync(Guid exceptDatasetId, CancellationToken cancellationToken)
    {
        var present = await (from image in db.Set<DatasetImage>()
                             join dataset in db.Datasets on image.DatasetId equals dataset.Id
                             where dataset.Id != exceptDatasetId && dataset.Status == DatasetStatus.Ready && dataset.Kind == DatasetKind.Training && image.PerceptualHash != null && image.Check != PhotoCheck.Refused
                             select image.PerceptualHash!.Value).ToListAsync(cancellationToken);
        return [.. present, .. await db.RewardedPhotos.Select(p => p.Hash).ToListAsync(cancellationToken)];
    }

    /// <summary>In SQL, because the same photo may be there from an earlier dataset. Photos of the ready-made dataset are never deleted.</summary>
    public Task RememberRewardedAsync(Guid datasetId, CancellationToken cancellationToken) =>
        db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO rewarded_photos ("OwnerId", "Hash")
            SELECT "OwnerId", "PerceptualHash" FROM dataset_images
            WHERE "DatasetId" = {datasetId} AND "PerceptualHash" IS NOT NULL AND NOT "SharesFiles" AND "Check" <> 'Refused'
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

    public void AddRange(IEnumerable<Annotation> annotations) => db.Set<Annotation>().AddRange(annotations);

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

    /// <summary>A library class without photos in the catalogue has nothing to offer: only datasets that use it still show it.</summary>
    private IQueryable<ObjectClass> VisibleTo(Guid userId) =>
        db.Classes.Where(c => c.OwnerId == userId
            || (c.OwnerId == null && (
                db.Datasets.Any(d => (d.OwnerId == StarterLibrary.OwnerId || d.OwnerId == userId) && d.Classes.Any(used => used.ClassId == c.Id))
                || db.Set<Annotation>().Any(a => a.ClassId == c.Id && db.Set<DatasetImage>().Any(i => i.Id == a.ImageId && i.PublishedAt != null)))));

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
            [DeadLetters.Counter] = await db.DeadLettersAsync(cancellationToken),
        };
        var uploads = await db.Set<DatasetImage>().Where(i => i.UploadedAt >= since).Select(i => i.UploadedAt!.Value).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["uploads"] = [.. uploads.Select(u => (u, 1L))],
        });
    }
}
