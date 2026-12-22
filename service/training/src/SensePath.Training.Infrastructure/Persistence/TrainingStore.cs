using Microsoft.EntityFrameworkCore;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Infrastructure.Persistence;

internal sealed class TrainingStore(TrainingDb db) : ITrainingStore
{
    public Task<TrainableDataset?> FindDatasetAsync(Guid datasetId, CancellationToken cancellationToken) =>
        db.Datasets.SingleOrDefaultAsync(d => d.DatasetId == datasetId, cancellationToken);

    public async Task<IReadOnlyList<TrainableDataset>> DatasetsOfAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Datasets.Where(d => d.OwnerId == ownerId).OrderByDescending(d => d.ReadyAt).ToListAsync(cancellationToken);

    public Task<TrainingJob?> FindJobAsync(Guid id, CancellationToken cancellationToken) =>
        db.Jobs.SingleOrDefaultAsync(j => j.Id == id, cancellationToken);

    public async Task<IReadOnlyList<TrainingJob>> JobsAsync(Guid? ownerId, CancellationToken cancellationToken) =>
        await db.Jobs.Where(j => ownerId == null || j.OwnerId == ownerId).OrderByDescending(j => j.CreatedAt).Take(200).ToListAsync(cancellationToken);

    public Task<bool> HasActiveJobAsync(Guid datasetId, CancellationToken cancellationToken) =>
        db.Jobs.AnyAsync(j => j.DatasetId == datasetId && (j.Status == JobStatus.Queued || j.Status == JobStatus.Running), cancellationToken);

    public Task<ModelVersion?> FindModelAsync(Guid id, CancellationToken cancellationToken) =>
        db.Models.SingleOrDefaultAsync(m => m.Id == id, cancellationToken);

    public async Task<IReadOnlyList<ModelVersion>> ModelsAsync(Guid? ownerId, CancellationToken cancellationToken) =>
        await db.Models.Where(m => ownerId == null || m.OwnerId == ownerId).OrderByDescending(m => m.CreatedAt).Take(200).ToListAsync(cancellationToken);

    public async Task<int> NextVersionAsync(Guid datasetId, CancellationToken cancellationToken) =>
        (await db.Models.Where(m => m.DatasetId == datasetId).MaxAsync(m => (int?)m.Version, cancellationToken) ?? 0) + 1;

    public void Add(TrainableDataset dataset) => db.Datasets.Add(dataset);

    public void Add(TrainingJob job) => db.Jobs.Add(job);

    public void Add(ModelVersion model) => db.Models.Add(model);

    public Task SaveChangesAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);

    public async Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var counters = new Dictionary<string, long>(StringComparer.Ordinal)
        {
            ["jobs"] = await db.Jobs.CountAsync(cancellationToken),
            ["succeededJobs"] = await db.Jobs.CountAsync(j => j.Status == JobStatus.Succeeded, cancellationToken),
            ["failedJobs"] = await db.Jobs.CountAsync(j => j.Status == JobStatus.Failed, cancellationToken),
            ["models"] = await db.Models.CountAsync(cancellationToken),
            ["publishedModels"] = await db.Models.CountAsync(m => m.PublishedAt != null, cancellationToken),
        };
        var jobs = await db.Jobs.Where(j => j.CreatedAt >= since).Select(j => j.CreatedAt).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["jobs"] = [.. jobs.Select(j => (j, 1L))],
        });
    }
}
