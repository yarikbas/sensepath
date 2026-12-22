using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>Deletes what deleted photos and datasets left in storage and in the labeling tool.</summary>
public sealed class Leftovers(ICatalogStore store, IBlobStorage blobs, ILabelingTool labeling, TimeProvider clock)
{
    private const int BatchSize = 100;

    /// <summary>After this many failures storage is probably down: the rest waits for the next run.</summary>
    private const int MaxFailures = 5;

    /// <exception cref="AggregateException">Something could not be deleted; it stays in the list and is tried again.</exception>
    public async Task CleanAsync(CancellationToken ct)
    {
        var failures = new List<Exception>();
        while (failures.Count < MaxFailures && await store.DueLeftoversAsync(clock.GetUtcNow(), BatchSize, ct) is { Count: > 0 } due)
        {
            foreach (var leftover in due)
            {
                try
                {
                    await DeleteAsync(leftover, ct);
                    await store.SetNextTryAsync(leftover, leftover.AfterDeletion(clock.GetUtcNow()), ct);
                }
#pragma warning disable CA1031 // One file must not hold up the others, whatever is wrong with it.
                catch (Exception e) when (!ct.IsCancellationRequested)
#pragma warning restore CA1031
                {
                    failures.Add(e);
                    await store.SetNextTryAsync(leftover, Leftover.AfterFailure(clock.GetUtcNow()), ct);
                    if (failures.Count == MaxFailures)
                    {
                        break;
                    }
                }
            }
        }

        if (failures.Count > 0)
        {
            throw new AggregateException("Some leftovers could not be deleted.", failures);
        }
    }

    private Task DeleteAsync(Leftover leftover, CancellationToken ct) => leftover.Kind == LeftoverKind.File
        ? blobs.DeleteAsync(leftover.Target, ct)
        : labeling.DeleteProjectAsync(leftover.Target, ct);
}
