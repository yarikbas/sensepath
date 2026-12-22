using Microsoft.EntityFrameworkCore;
using SensePath.Support.Application;
using SensePath.Support.Domain;

namespace SensePath.Support.Infrastructure.Persistence;

internal sealed class SupportStore(SupportDb db) : ISupportStore
{
    private const int MaxRows = 200;

    private IQueryable<Ticket> WithMessages => db.Tickets.Include(t => t.Messages.OrderBy(m => m.SentAt));

    public Task<Ticket?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        WithMessages.SingleOrDefaultAsync(t => t.Id == id, cancellationToken);

    public async Task<IReadOnlyList<Ticket>> OwnedByAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await WithMessages.Where(t => t.OwnerId == ownerId).OrderByDescending(t => t.UpdatedAt).Take(MaxRows).AsSplitQuery().ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Ticket>> QueueAsync(TicketStatus? status, CancellationToken cancellationToken) =>
        await WithMessages.Where(t => status == null || t.Status == status).OrderBy(t => t.UpdatedAt).Take(MaxRows).AsSplitQuery().ToListAsync(cancellationToken);

    public async Task<SupportStats> StatsAsync(CancellationToken cancellationToken)
    {
        var counts = await db.Tickets.GroupBy(t => t.Status).Select(g => new { g.Key, Count = g.Count() }).ToListAsync(cancellationToken);
        int Count(TicketStatus s) => counts.FirstOrDefault(c => c.Key == s)?.Count ?? 0;
        return new SupportStats(Count(TicketStatus.Open), Count(TicketStatus.Answered), Count(TicketStatus.Closed));
    }

    public void Add(Ticket ticket) => db.Tickets.Add(ticket);

    public void Add(TicketMessage message) => db.Messages.Add(message);

    public async Task DeleteUserAsync(Guid userId, CancellationToken cancellationToken)
    {
        await db.Tickets.Where(t => t.OwnerId == userId).ExecuteDeleteAsync(cancellationToken); // messages go with them
        await db.Messages.Where(m => m.AuthorId == userId).ExecuteUpdateAsync(s => s.SetProperty(m => m.AuthorName, string.Empty), cancellationToken);
    }

    public Task SaveAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);

    public async Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var counts = await StatsAsync(cancellationToken);
        var counters = new Dictionary<string, long>(StringComparer.Ordinal)
        {
            ["tickets"] = counts.Total,
            ["open"] = counts.Open,
            ["answered"] = counts.Answered,
            ["closed"] = counts.Closed,
        };
        var opened = await db.Tickets.Where(t => t.CreatedAt >= since).Select(t => t.CreatedAt).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["tickets"] = [.. opened.Select(t => (t, 1L))],
        });
    }
}
