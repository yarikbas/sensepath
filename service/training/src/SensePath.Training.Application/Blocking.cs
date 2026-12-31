using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// Applies an account block or unblock from identity. Runs while the event is handled (the caller saves).
/// </summary>
public sealed class Blocking(ITrainingStore store, IComputeProvider compute, WaitingJobs waiting, TimeProvider clock)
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

        // A job the owner's computer is running for someone else can no longer be reported on: fail it now, as
        // disconnecting the computer does, so that the other person can start it again. The owner's own job stays: the
        // program goes on with it and reports after the block. If that takes more than a day, QuietJobs ends it.
        foreach (var computer in await store.ComputersOfAsync(ownerId, ct))
        {
            foreach (var job in (await store.RunningJobsOnAsync(computer.Id, ct)).Where(j => j.OwnerId != ownerId))
            {
                job.Fail(FailureCodes.ComputerDisconnected, now);
            }
        }

        // A block is lifted some day, but nobody knows when: without workers the jobs wait for that.
        if (compute.HasWorkers)
        {
            await waiting.ServerGoneAsync(ct);
        }
    }

    public Task UnblockAsync(Guid ownerId, DateTimeOffset at, CancellationToken ct) =>
        store.ApplyUnblockAsync(ownerId, at, ct);
}
