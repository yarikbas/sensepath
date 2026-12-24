using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// Applies an account block or unblock from identity. Runs while the event is handled (the caller saves).
/// </summary>
public sealed class Blocking(ITrainingStore store, IComputeProvider compute, TimeProvider clock)
{
    public async Task BlockAsync(Guid ownerId, DateTimeOffset at, CancellationToken ct)
    {
        // The block does not take effect when a newer unblock already won; then there is nothing to refuse.
        if (!await store.ApplyBlockAsync(ownerId, at, ct))
        {
            return;
        }

        // Persist the block before the queries below, so they see the owner as blocked (a not-yet-saved change
        // is invisible to a query). The caller's final SaveChanges commits the job changes made here.
        await store.SaveChangesAsync(ct);
        var now = clock.GetUtcNow();

        // A job the owner's computer is running for someone else can no longer be reported on: the refused
        // computer keeps retrying, which would keep refreshing its liveness and hide the job from the inactivity
        // cleanup. Fail those jobs now, as disconnecting the computer does, so the training reroutes.
        foreach (var computer in await store.ComputersOfAsync(ownerId, ct))
        {
            foreach (var job in await store.RunningJobsOnAsync(computer.Id, ct))
            {
                job.Fail(FailureCodes.ComputerDisconnected, now);
            }
        }

        // If this block removed the last server computer, the queued remote jobs that were waiting for one are
        // stranded: new routing avoids it, but theirs was decided already. Move them to the cluster when it has
        // workers, so they run instead of waiting until the inactivity sweep fails them a week later.
        if (compute.HasWorkers && !await store.HasServerComputerAsync(ct))
        {
            foreach (var job in await store.JobsWaitingForServerAsync(ct))
            {
                if (await store.FindDatasetAsync(job.DatasetId, ct) is { } dataset)
                {
                    job.SendToCluster();
                    compute.Submit(job, dataset);
                }
            }
        }
    }

    public Task UnblockAsync(Guid ownerId, DateTimeOffset at, CancellationToken ct) =>
        store.ApplyUnblockAsync(ownerId, at, ct);
}
