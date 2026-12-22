using SensePath.Support.Domain;

namespace SensePath.Support.Application;

/// <summary>Support tickets: users ask, support staff (role support or admin) answer.</summary>
public sealed class SupportService(ISupportStore store, TimeProvider time)
{
    public async Task<Ticket> OpenAsync(Caller caller, string subject, string text, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(caller);
        var ticket = Ticket.Open(caller.UserId, caller.Name, subject, text, time.GetUtcNow());
        store.Add(ticket);
        await store.SaveAsync(cancellationToken);
        return ticket;
    }

    public Task<IReadOnlyList<Ticket>> MineAsync(Caller caller, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(caller);
        return store.OwnedByAsync(caller.UserId, cancellationToken);
    }

    /// <summary>The ticket if the caller owns it or is staff; otherwise "not found", so ids reveal nothing.</summary>
    public async Task<Ticket> GetAsync(Caller caller, Guid id, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(caller);
        var ticket = await store.FindAsync(id, cancellationToken);
        if (ticket is null || (ticket.OwnerId != caller.UserId && !caller.IsStaff))
        {
            throw new NotFoundException($"Ticket {id} was not found.");
        }

        return ticket;
    }

    /// <summary>Staff answering someone else's ticket reply as support; on their own ticket everybody writes as its owner.</summary>
    public async Task<Ticket> ReplyAsync(Caller caller, Guid id, string text, CancellationToken cancellationToken)
    {
        var ticket = await GetAsync(caller, id, cancellationToken);
        var fromStaff = caller.IsStaff && ticket.OwnerId != caller.UserId;
        store.Add(ticket.Reply(caller.UserId, caller.Name, fromStaff, text, time.GetUtcNow()));
        await store.SaveAsync(cancellationToken);
        return ticket;
    }

    public async Task<Ticket> CloseAsync(Caller caller, Guid id, CancellationToken cancellationToken)
    {
        var ticket = await GetAsync(caller, id, cancellationToken);
        ticket.Close(time.GetUtcNow());
        await store.SaveAsync(cancellationToken);
        return ticket;
    }

    public Task<IReadOnlyList<Ticket>> QueueAsync(Caller caller, TicketStatus? status, CancellationToken cancellationToken)
    {
        RequireStaff(caller);
        return store.QueueAsync(status, cancellationToken);
    }

    public Task<SupportStats> StatsAsync(Caller caller, CancellationToken cancellationToken)
    {
        RequireStaff(caller);
        return store.StatsAsync(cancellationToken);
    }

    /// <summary>The person's tickets go. What they answered to others as support stays, without their name.</summary>
    public Task UserDeletedAsync(Guid userId, CancellationToken cancellationToken) => store.DeleteUserAsync(userId, cancellationToken);

    private static void RequireStaff(Caller caller)
    {
        ArgumentNullException.ThrowIfNull(caller);
        if (!caller.IsStaff)
        {
            throw new ForbiddenException("Only support staff may do this.");
        }
    }
}
