namespace SensePath.Messaging;

/// <summary>
/// Set once the database schema is up to date. Migrations run in the background while the host starts, so readiness
/// and the outbox relay wait for it. Register one per service and mark it when the migrations are done.
/// </summary>
public sealed class MigrationState
{
    private readonly TaskCompletionSource _done = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public bool Completed => _done.Task.IsCompleted;

    public void MarkCompleted() => _done.TrySetResult();

    public Task WaitAsync(CancellationToken cancellationToken) => _done.Task.WaitAsync(cancellationToken);
}
