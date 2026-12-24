using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// Deletes what training made of a dataset or keeps about a person. Runs while an event is handled (the caller saves):
/// files go first, so while storage is down nothing changes and the event is tried again.
/// </summary>
public sealed class Deletion(ITrainingStore store, ITrainingFiles files, IComputeProvider compute, ITrainingEvents events, TimeProvider clock)
{
    public async Task DatasetAsync(Guid datasetId, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        foreach (var job in await store.JobsOfDatasetAsync(datasetId, ct))
        {
            if (job.IsActive && !job.WaitsForComputer)
            {
                compute.Cancel(job);
            }

            await files.DeleteModelsAsync(job.ArtifactPrefix, ct);
            store.Remove(job);
        }

        foreach (var model in await store.ModelsOfDatasetAsync(datasetId, ct))
        {
            if (model.IsPublished)
            {
                events.ModelUnpublished(model, now);
            }

            store.Remove(model);
        }

        if (await store.FindDatasetAsync(datasetId, ct) is { } dataset)
        {
            store.Remove(dataset);
        }
    }

    public async Task UserAsync(Guid userId, CancellationToken ct)
    {
        foreach (var dataset in await store.DatasetsOfAsync(userId, ct))
        {
            await DatasetAsync(dataset.DatasetId, ct);
        }

        // The computers of an admin train other people's datasets; nobody will finish those jobs.
        var now = clock.GetUtcNow();
        foreach (var computer in await store.ComputersOfAsync(userId, ct))
        {
            foreach (var job in await store.RunningJobsOnAsync(computer.Id, ct))
            {
                job.Fail(FailureCodes.ComputerDisconnected, now);
            }
        }

        await store.DeleteComputersAndPreferenceAsync(userId, ct);
        // Drop the block row so the deleted account leaves nothing behind. The computers are gone now, so a late,
        // out-of-order block or unblock event has nothing to record state against and cannot resurrect it.
        await store.MarkOwnerDeletedAsync(userId, ct);
    }
}
