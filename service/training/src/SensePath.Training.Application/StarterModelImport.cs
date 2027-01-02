using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// Publishes the model that comes with the release, so a new user has something to put on a device before training
/// anything. Waits until catalog announces the ready-made dataset; runs again and again and adds a model only once.
/// </summary>
public sealed class StarterModelImport(IStarterModelFile file, ITrainingStore store, ITrainingFiles files, ITrainingEvents events, TimeProvider clock)
{
    public async Task RunAsync(CancellationToken ct)
    {
        if (file.Model is not { } shipped
            || await store.FindStarterAsync(ct) is not { } dataset
            || !dataset.Labels.SequenceEqual(shipped.Labels, StringComparer.Ordinal))
        {
            return;
        }

        if (await store.FindJobAsync(shipped.Id, ct) is { } added)
        {
            await AddEvaluationAsync(added, shipped, ct);
            return;
        }

        var now = clock.GetUtcNow();
        var job = TrainingJob.Shipped(shipped.Id, dataset, shipped.Epochs, now);
        var key = $"{job.ArtifactPrefix}{ComputerJobs.OnnxFile}";
        await using (var onnx = file.OpenOnnx())
        {
            await files.SaveModelAsync(key, onnx, ct);
        }

        string? blobKey = null;
        await using (var blob = file.OpenBlob())
        {
            if (blob is not null)
            {
                blobKey = $"{job.ArtifactPrefix}{ComputerJobs.BlobFile}";
                await files.SaveModelAsync(blobKey, blob, ct);
            }
        }

        var model = job.Succeed(shipped.Metrics, key, blobKey, await store.NextVersionAsync(dataset.DatasetId, ct), now, dataset.Name, shipped.Evaluation)!;
        model.PublishShipped(now);
        store.Add(job);
        store.Add(model);
        events.ModelPublished(model);
        await store.SaveChangesAsync(ct);
    }

    /// <summary>An installation may have the model since before its counts were kept.</summary>
    private async Task AddEvaluationAsync(TrainingJob job, StarterModel shipped, CancellationToken ct)
    {
        if (shipped.Evaluation is not { } evaluation
            || job.ModelId is not { } id
            || await store.FindModelAsync(id, ct) is not { Evaluation: null } model)
        {
            return;
        }

        model.Measured(shipped.Metrics, evaluation);
        if (model.IsPublished)
        {
            events.ModelPublished(model);
        }

        await store.SaveChangesAsync(ct);
    }
}
