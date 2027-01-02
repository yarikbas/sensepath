using Microsoft.EntityFrameworkCore;
using SensePath.Messaging;
using SensePath.ServiceDefaults;
using SensePath.Support.Application;
using SensePath.Support.Domain;

namespace SensePath.Support.Infrastructure.Persistence;

internal sealed class SupportStore(SupportDb db) : ISupportStore
{
    /// <summary>Of the answered questions: the newest ones. What still waits is always listed whole.</summary>
    private const int MaxAnswered = 200;

    private IQueryable<Ticket> WithMessages => db.Tickets.Include(t => t.Messages.OrderBy(m => m.SentAt));

    public Task<Ticket?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        WithMessages.SingleOrDefaultAsync(t => t.Id == id, cancellationToken);

    public async Task<IReadOnlyList<Ticket>> OwnedByAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await WithMessages.Where(t => t.OwnerId == ownerId).OrderByDescending(t => t.UpdatedAt).AsSplitQuery().ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Ticket>> WaitingAsync(CancellationToken cancellationToken) =>
        await WithMessages.Where(t => t.Status == TicketStatus.Open)
            .OrderByDescending(t => t.Urgent).ThenBy(t => t.UpdatedAt).AsSplitQuery().ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Ticket>> ForAdminAsync(CancellationToken cancellationToken)
    {
        var asked = WithMessages.Where(t => t.AdminAskedAt != null);
        var waiting = await asked.Where(t => t.AdminAnsweredAt == null && t.Status != TicketStatus.Closed)
            .OrderByDescending(t => t.Urgent).ThenBy(t => t.AdminAskedAt).AsSplitQuery().ToListAsync(cancellationToken);
        var answered = await asked.Where(t => t.AdminAnsweredAt != null || t.Status == TicketStatus.Closed)
            .OrderByDescending(t => t.AdminAskedAt).ThenBy(t => t.Id).Take(MaxAnswered).AsSplitQuery().ToListAsync(cancellationToken);
        return [.. waiting, .. answered];
    }

    public async Task<Page<Ticket>> HistoryAsync(Guid? staffId, string? search, int page, int pageSize, CancellationToken cancellationToken)
    {
        var found = WithMessages.Where(t => t.Status != TicketStatus.Open);
        if (staffId is { } id)
        {
            found = found.Where(t => t.AssigneeId == id || t.Messages.Any(m => m.AuthorId == id && m.FromStaff));
        }

        if (!string.IsNullOrEmpty(search))
        {
            var pattern = $"%{search.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal)}%";
            found = found.Where(t => EF.Functions.ILike(t.Subject, pattern, "\\") || EF.Functions.ILike(t.OwnerName, pattern, "\\"));
        }

        var total = await found.CountAsync(cancellationToken);
        var items = await found.OrderByDescending(t => t.UpdatedAt).ThenBy(t => t.Id).Skip((page - 1) * pageSize).Take(pageSize).AsSplitQuery().ToListAsync(cancellationToken);
        return new Page<Ticket>(items, total);
    }

    public async Task<SupportStats> StatsAsync(CancellationToken cancellationToken)
    {
        var counts = await db.Tickets.GroupBy(_ => 1).Select(g => new
        {
            Open = g.Count(t => t.Status == TicketStatus.Open),
            Answered = g.Count(t => t.Status == TicketStatus.Answered),
            Closed = g.Count(t => t.Status == TicketStatus.Closed),
            Urgent = g.Count(t => t.Urgent && t.Status == TicketStatus.Open),
            WaitingForAdmin = g.Count(t => t.AdminAskedAt != null && t.AdminAnsweredAt == null && t.Status != TicketStatus.Closed),
            Helped = g.Count(t => t.Helped == true),
            NotHelped = g.Count(t => t.Helped == false),
        }).SingleOrDefaultAsync(cancellationToken);
        return counts is null
            ? new SupportStats(0, 0, 0, 0, 0, 0, 0)
            : new SupportStats(counts.Open, counts.Answered, counts.Closed, counts.Urgent, counts.WaitingForAdmin, counts.Helped, counts.NotHelped);
    }

    public void Add(Ticket ticket) => db.Tickets.Add(ticket);

    public void Add(TicketMessage message) => db.Messages.Add(message);

    public void Add(TicketRecording recording) => db.Recordings.Add(recording);

    public Task<TicketRecording?> FindRecordingAsync(Guid messageId, CancellationToken cancellationToken) =>
        db.Recordings.AsNoTracking().SingleOrDefaultAsync(r => r.MessageId == messageId, cancellationToken);

    public Task<Colleague?> FindColleagueAsync(Guid id, CancellationToken cancellationToken) => db.Colleagues.SingleOrDefaultAsync(c => c.Id == id && c.LeftAt == null, cancellationToken);

    public async Task<IReadOnlyList<Colleague>> ColleaguesAsync(DateTimeOffset seenSince, CancellationToken cancellationToken) =>
        await db.Colleagues.AsNoTracking().Where(c => c.SeenAt >= seenSince && c.LeftAt == null).OrderBy(c => c.Name).ToListAsync(cancellationToken);

    public async Task SeenAsync(Guid id, string name, DateTimeOffset now, CancellationToken cancellationToken) =>
        await db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO colleagues ("Id", "Name", "SeenAt") VALUES ({id}, {name}, {now})
            ON CONFLICT ("Id") DO UPDATE SET "Name" = excluded."Name", "SeenAt" = excluded."SeenAt",
                "LeftAt" = CASE WHEN colleagues."LeftAt" < {now - Colleague.TokenOutlivesRole} THEN NULL ELSE colleagues."LeftAt" END
            """,
            cancellationToken);

    public async Task<IReadOnlyList<FrequentQuestion>> QuestionsAsync(string? language, CancellationToken cancellationToken) =>
        await db.Questions.AsNoTracking().Where(q => language == null || q.Language == language).OrderBy(q => q.CreatedAt).ThenBy(q => q.Id).ToListAsync(cancellationToken);

    public Task<FrequentQuestion?> FindQuestionAsync(Guid id, CancellationToken cancellationToken) => db.Questions.SingleOrDefaultAsync(q => q.Id == id, cancellationToken);

    public void Add(FrequentQuestion question) => db.Questions.Add(question);

    public void Remove(FrequentQuestion question) => db.Questions.Remove(question);

    public async Task<IReadOnlyList<QuickReply>> QuickRepliesAsync(CancellationToken cancellationToken) =>
        await db.QuickReplies.AsNoTracking().OrderBy(q => q.Title).ToListAsync(cancellationToken);

    public Task<QuickReply?> FindQuickReplyAsync(Guid id, CancellationToken cancellationToken) => db.QuickReplies.SingleOrDefaultAsync(q => q.Id == id, cancellationToken);

    public void Add(QuickReply reply) => db.QuickReplies.Add(reply);

    public void Remove(QuickReply reply) => db.QuickReplies.Remove(reply);

    public async Task DeleteUserAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await db.RememberDeletedAsync(userId, now, cancellationToken);
        await db.Tickets.Where(t => t.OwnerId == userId).ExecuteDeleteAsync(cancellationToken); // messages go with them
        await db.Messages.Where(m => m.AuthorId == userId).ExecuteUpdateAsync(s => s.SetProperty(m => m.AuthorName, string.Empty), cancellationToken);
        await FreeTicketsOfAsync(userId, cancellationToken);
        await db.Colleagues.Where(c => c.Id == userId).ExecuteDeleteAsync(cancellationToken);
    }

    public async Task LeftTeamAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await db.Colleagues.Where(c => c.Id == userId).ExecuteUpdateAsync(s => s.SetProperty(c => c.LeftAt, now), cancellationToken);
        await FreeTicketsOfAsync(userId, cancellationToken);
    }

    public Task JoinedTeamAsync(Guid userId, CancellationToken cancellationToken) =>
        db.Colleagues.Where(c => c.Id == userId).ExecuteUpdateAsync(s => s.SetProperty(c => c.LeftAt, (DateTimeOffset?)null), cancellationToken);

    private Task<int> FreeTicketsOfAsync(Guid staffId, CancellationToken cancellationToken) =>
        db.Tickets.Where(t => t.AssigneeId == staffId)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.AssigneeId, (Guid?)null).SetProperty(t => t.AssignedAt, (DateTimeOffset?)null), cancellationToken);

    public async Task SaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new DomainException("TicketTaken", "Somebody else has just changed this ticket.");
        }
    }

    public async Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var counts = await StatsAsync(cancellationToken);
        var counters = new Dictionary<string, long>(StringComparer.Ordinal)
        {
            ["tickets"] = counts.Total,
            ["open"] = counts.Open,
            ["answered"] = counts.Answered,
            ["closed"] = counts.Closed,
            ["waitingForAdmin"] = counts.WaitingForAdmin,
            ["helped"] = counts.Helped,
            ["notHelped"] = counts.NotHelped,
            [DeadLetters.Counter] = await db.DeadLettersAsync(cancellationToken),
        };
        var opened = await db.Tickets.Where(t => t.CreatedAt >= since).Select(t => t.CreatedAt).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["tickets"] = [.. opened.Select(t => (t, 1L))],
        });
    }
}
