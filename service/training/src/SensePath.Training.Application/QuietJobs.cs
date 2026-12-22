using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// Ends trainings nobody works on any more: a crashed worker, a computer that never came back, a request that got
/// lost. Without this they would block their datasets until somebody cancels them.
/// </summary>
public sealed class QuietJobs(ITrainingStore store, IComputeProvider compute, TimeProvider clock)
{
    /// <summary>A laptop may be closed for a night: its program goes on with the same job in the morning.</summary>
    private static readonly TimeSpan QuietLimit = TimeSpan.FromDays(1);

    /// <summary>Kafka keeps a request for a week, so after that no worker can take it.</summary>
    private static readonly TimeSpan WaitingLimit = TimeSpan.FromDays(7);

    public async Task FailAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        foreach (var job in await store.QuietJobsAsync(now - QuietLimit, now - WaitingLimit, ct))
        {
            job.Fail(job.Status == JobStatus.Queued ? FailureCodes.NobodyTookIt : FailureCodes.NoSignOfLife, now);
            if (!job.WaitsForComputer)
            {
                compute.Cancel(job); // a worker that wakes up later drops it
            }
        }

        await store.SaveChangesAsync(ct);
    }
}
