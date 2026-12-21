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

    public Task SaveAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);
}
