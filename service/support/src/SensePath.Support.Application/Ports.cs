using SensePath.Support.Domain;

namespace SensePath.Support.Application;

/// <summary>How many tickets are in each state.</summary>
public sealed record SupportStats(int Open, int Answered, int Closed)
{
    public int Total => Open + Answered + Closed;
}

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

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

    /// <summary>Deletes the user's tickets and their name on the replies they gave as support.</summary>
    Task DeleteUserAsync(Guid userId, CancellationToken cancellationToken);

    Task SaveAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}
