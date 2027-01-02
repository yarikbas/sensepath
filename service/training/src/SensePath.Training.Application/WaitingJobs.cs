using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// Jobs that wait for a connected computer after the last such computer has gone. New ones are routed around it, but
/// where these go was decided before, and they would block their datasets for a week. The caller saves.
/// </summary>
public sealed class WaitingJobs(ITrainingStore store, IComputeProvider compute, TimeProvider clock)
{
    /// <summary>They go to the workers of the cluster; without workers they fail.</summary>
    public async Task ServerGoneAsync(CancellationToken ct)
    {
        if (await store.HasServerComputerAsync(ct))
        {
            return;
        }

        foreach (var job in await store.JobsWaitingForServerAsync(ct))
        {
            if (compute.HasWorkers && await store.FindDatasetAsync(job.DatasetId, ct) is { } dataset)
            {
                job.SendToCluster();
                compute.Submit(job, dataset);
            }
            else
            {
                job.Fail(FailureCodes.ComputerDisconnected, clock.GetUtcNow());
            }
        }
    }

    public async Task OwnComputerGoneAsync(Guid ownerId, CancellationToken ct)
    {
        if (await store.HasOwnComputerAsync(ownerId, ct))
        {
            return;
        }

        foreach (var job in await store.JobsWaitingForOwnComputerAsync(ownerId, ct))
        {
            job.Fail(FailureCodes.ComputerDisconnected, clock.GetUtcNow());
        }
    }
}
