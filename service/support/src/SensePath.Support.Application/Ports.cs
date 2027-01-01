using SensePath.Support.Domain;

namespace SensePath.Support.Application;

/// <summary>How many tickets are in each state.</summary>
/// <param name="WaitingForAdmin">Support asked an admin and got no answer yet.</param>
/// <param name="Helped">Closed tickets whose owner said that the answer helped.</param>
public sealed record SupportStats(int Open, int Answered, int Closed, int Urgent, int WaitingForAdmin, int Helped, int NotHelped)
{
    public int Total => Open + Answered + Closed;
}

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

public sealed record Page<T>(IReadOnlyList<T> Items, int Total);

/// <summary>Tells the other services what happened, together with the change that caused it.</summary>
public interface ISupportEvents
{
    /// <summary>The team wrote to the owner of the ticket.</summary>
    void TicketAnswered(Ticket ticket, TicketMessage answer);
}

/// <summary>Persistence of the support service.</summary>
public interface ISupportStore
{
    /// <summary>A ticket with its messages.</summary>
    Task<Ticket?> FindAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>The user's tickets with their messages, last updated first.</summary>
    Task<IReadOnlyList<Ticket>> OwnedByAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>Tickets that wait for support: urgent first, then the longest-waiting.</summary>
    Task<IReadOnlyList<Ticket>> WaitingAsync(CancellationToken cancellationToken);

    /// <summary>Tickets that support asked an admin about: unanswered first, then the longest-waiting.</summary>
    Task<IReadOnlyList<Ticket>> ForAdminAsync(CancellationToken cancellationToken);

    /// <summary>Tickets that were answered or closed, newest first; of one member of the team when <paramref name="staffId"/> is given.</summary>
    Task<Page<Ticket>> HistoryAsync(Guid? staffId, string? search, int page, int pageSize, CancellationToken cancellationToken);

    Task<SupportStats> StatsAsync(CancellationToken cancellationToken);

    void Add(Ticket ticket);

    void Add(TicketMessage message);

    void Add(TicketRecording recording);

    Task<TicketRecording?> FindRecordingAsync(Guid messageId, CancellationToken cancellationToken);

    Task<Colleague?> FindColleagueAsync(Guid id, CancellationToken cancellationToken);

    Task<IReadOnlyList<Colleague>> ColleaguesAsync(DateTimeOffset seenSince, CancellationToken cancellationToken);

    /// <summary>Remembers a member of the team, or that they came again.</summary>
    Task SeenAsync(Guid id, string name, DateTimeOffset now, CancellationToken cancellationToken);

    Task<IReadOnlyList<FrequentQuestion>> QuestionsAsync(string? language, CancellationToken cancellationToken);

    Task<FrequentQuestion?> FindQuestionAsync(Guid id, CancellationToken cancellationToken);

    void Add(FrequentQuestion question);

    void Remove(FrequentQuestion question);

    Task<IReadOnlyList<QuickReply>> QuickRepliesAsync(CancellationToken cancellationToken);

    Task<QuickReply?> FindQuickReplyAsync(Guid id, CancellationToken cancellationToken);

    void Add(QuickReply reply);

    void Remove(QuickReply reply);

    /// <summary>Deletes the user's tickets and their name on the replies they gave as support; what they held is free again.</summary>
    /// <summary>The person does not belong to the team any more: nobody can hand them a ticket, and the ones they held are free.</summary>
    Task LeftTeamAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken);

    Task JoinedTeamAsync(Guid userId, CancellationToken cancellationToken);

    Task DeleteUserAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken);

    /// <exception cref="DomainException"><c>TicketTaken</c>: somebody changed the same ticket a moment earlier.</exception>
    Task SaveAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}
