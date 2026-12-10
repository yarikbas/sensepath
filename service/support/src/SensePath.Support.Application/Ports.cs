using SensePath.Support.Domain;

namespace SensePath.Support.Application;

/// <summary>How many tickets are in each state.</summary>
public sealed record SupportStats(int Open, int Answered, int Closed)
{
    public int Total => Open + Answered + Closed;
}

/// <summary>Persistence of the support service.</summary>
public interface ISupportStore
{
    /// <summary>A ticket with its messages.</summary>
    Task<Ticket?> FindAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>The user's tickets with their messages, last updated first.</summary>
    Task<IReadOnlyList<Ticket>> OwnedByAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>Tickets for support, oldest update first so the longest-waiting come first; all states when <paramref name="status"/> is null.</summary>
    Task<IReadOnlyList<Ticket>> QueueAsync(TicketStatus? status, CancellationToken cancellationToken);

    Task<SupportStats> StatsAsync(CancellationToken cancellationToken);

    void Add(Ticket ticket);

    void Add(TicketMessage message);

    Task SaveAsync(CancellationToken cancellationToken);
}
