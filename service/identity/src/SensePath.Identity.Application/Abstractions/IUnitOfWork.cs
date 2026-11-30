namespace SensePath.Identity.Application.Abstractions;

/// <summary>Port: one database transaction around a business change and its outgoing events.</summary>
public interface IUnitOfWork
{
    Task<ITransaction> BeginTransactionAsync(CancellationToken cancellationToken);

    Task SaveChangesAsync(CancellationToken cancellationToken);
}

/// <summary>Disposing without <see cref="CommitAsync"/> rolls back.</summary>
public interface ITransaction : IAsyncDisposable
{
    Task CommitAsync(CancellationToken cancellationToken);
}
