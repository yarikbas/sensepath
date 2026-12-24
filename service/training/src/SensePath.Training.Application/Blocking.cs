using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// Applies an account block or unblock from identity. Runs while the event is handled (the caller saves).
/// </summary>
public sealed class Blocking(ITrainingStore store, TimeProvider clock)
{
    public async Task BlockAsync(Guid ownerId, DateTimeOffset at, CancellationToken ct)
    {
        // When the block takes effect (it does not when a newer unblock already won), the owner's computers can
        // no longer report, so a job one is running — another person's training on a shared server computer —
        // would hang: the refused computer keeps retrying, which would otherwise keep refreshing its liveness and
        // hide the job from the inactivity cleanup. Fail those jobs now, as disconnecting the computer does.
        if (await store.ApplyBlockAsync(ownerId, at, ct))
        {
            var now = clock.GetUtcNow();
            foreach (var computer in await store.ComputersOfAsync(ownerId, ct))
            {
                foreach (var job in await store.RunningJobsOnAsync(computer.Id, ct))
                {
                    job.Fail(FailureCodes.ComputerDisconnected, now);
                }
            }
        }
    }

    public Task UnblockAsync(Guid ownerId, DateTimeOffset at, CancellationToken ct) =>
        store.ApplyUnblockAsync(ownerId, at, ct);
}
