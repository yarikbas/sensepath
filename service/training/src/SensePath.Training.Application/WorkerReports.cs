using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// Applies what catalog and the worker report. Runs inside the inbox transaction (the caller saves),
/// and every step is safe to repeat: unknown jobs and late news are ignored.
/// </summary>
public sealed class WorkerReports(ITrainingStore store, ITrainingFiles files)
{
    public async Task DatasetReadyAsync(Guid datasetId, Guid ownerId, string name, IReadOnlyList<string> labels, int images, int annotations, string bucket, string manifestKey, DateTimeOffset at, bool isStarter, CancellationToken ct)
    {
        var existing = await store.FindDatasetAsync(datasetId, ct);
        if (existing is null && !await store.IsDeletedAsync(ownerId, ct))
        {
            store.Add(TrainableDataset.FromReady(datasetId, ownerId, name, labels, images, annotations, bucket, manifestKey, at, isStarter));
        }
        else if (at >= existing?.ReadyAt)
        {
            existing.Update(name, labels, images, annotations, bucket, manifestKey, at);
        }
    }

    public async Task StartedAsync(Guid jobId, string worker, DateTimeOffset at, CancellationToken ct) =>
        (await store.FindJobAsync(jobId, ct))?.Start(worker, at);

    public async Task ProgressAsync(Guid jobId, int epoch, double loss, double map50, DateTimeOffset at, CancellationToken ct) =>
        (await store.FindJobAsync(jobId, ct))?.Progress(epoch, loss, map50, at);

    public async Task SucceededAsync(Guid jobId, ModelMetrics metrics, ModelEvaluation? evaluation, string onnxKey, string? blobKey, DateTimeOffset at, CancellationToken ct)
    {
        var job = await store.FindJobAsync(jobId, ct);
        if (job is null)
        {
            // Its dataset was deleted while the worker finished: the model must not stay either.
            await files.DeleteModelsAsync(TrainingJob.ArtifactPrefixOf(jobId), ct);
            return;
        }

        if (!job.IsActive)
        {
            return;
        }

        var version = await store.NextVersionAsync(job.DatasetId, ct);
        try
        {
            if (job.Succeed(metrics, onnxKey, blobKey, version, at, job.DatasetName, evaluation) is { } model)
            {
                store.Add(model);
            }
        }
        catch (DomainException e) when (e.Code == "InvalidMetrics")
        {
            // The same report would be wrong again, and without an end the person would wait for nothing.
            job.Fail(FailureCodes.InvalidResult, at);
        }
    }

    public async Task FailedAsync(Guid jobId, string reason, DateTimeOffset at, CancellationToken ct) =>
        (await store.FindJobAsync(jobId, ct))?.Fail(reason, at);
}
