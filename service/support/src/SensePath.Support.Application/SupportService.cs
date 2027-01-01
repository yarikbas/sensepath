using SensePath.Support.Domain;

namespace SensePath.Support.Application;

/// <summary>Users ask, the support team answers. An admin helps with the tickets that support shows them.</summary>
public sealed class SupportService(ISupportStore store, ISupportEvents events, TimeProvider time)
{
    public const int HistoryPageSize = 25;

    public async Task<Ticket> OpenAsync(Caller caller, string subject, string text, bool urgent, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(caller);
        var ticket = Ticket.Open(caller.UserId, caller.Name, subject, text, time.GetUtcNow(), urgent);
        store.Add(ticket);
        await store.SaveAsync(cancellationToken);
        return ticket;
    }

    public Task<IReadOnlyList<Ticket>> MineAsync(Caller caller, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(caller);
        return store.OwnedByAsync(caller.UserId, cancellationToken);
    }

    /// <summary>The ticket if the caller owns it or may answer it; otherwise "not found", so ids reveal nothing.</summary>
    public async Task<Ticket> GetAsync(Caller caller, Guid id, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(caller);
        var ticket = await store.FindAsync(id, cancellationToken);
        var visible = ticket is not null
            && (ticket.OwnerId == caller.UserId || caller.IsSupport || (caller.IsAdmin && ticket.AdminAskedAt is not null));
        return visible ? ticket! : throw new NotFoundException($"Ticket {id} was not found.");
    }

    /// <summary>
    /// Support answering a ticket takes it; an admin helps with the ticket of somebody else. On their own ticket
    /// everybody writes as its owner.
    /// </summary>
    public async Task<Ticket> ReplyAsync(Caller caller, Guid id, string text, CancellationToken cancellationToken)
    {
        var ticket = await GetAsync(caller, id, cancellationToken);
        var now = time.GetUtcNow();
        var fromStaff = ticket.OwnerId != caller.UserId;
        if (fromStaff && !AnswersAsAdmin(caller, ticket))
        {
            ticket.Take(caller.UserId, now);
        }

        var message = ticket.Reply(caller.UserId, caller.Name, fromStaff, text, now);
        store.Add(message);
        if (fromStaff)
        {
            events.TicketAnswered(ticket, message);
            if (caller.IsAdmin)
            {
                ticket.AdminAnswered(now);
            }
        }

        await store.SaveAsync(cancellationToken);
        return ticket;
    }

    public async Task<Ticket> CloseAsync(Caller caller, Guid id, CancellationToken cancellationToken)
    {
        var ticket = await GetAsync(caller, id, cancellationToken);
        if (ticket.OwnerId != caller.UserId)
        {
            ticket.Take(caller.UserId, time.GetUtcNow());
        }

        ticket.Close(time.GetUtcNow());
        await store.SaveAsync(cancellationToken);
        return ticket;
    }

    public async Task<Ticket> RateAsync(Caller caller, Guid id, bool helped, CancellationToken cancellationToken)
    {
        var ticket = await OwnAsync(caller, id, cancellationToken);
        ticket.Rate(helped);
        await store.SaveAsync(cancellationToken);
        return ticket;
    }

    /// <summary>The sound of a message that its author spoke.</summary>
    public async Task AttachAsync(Caller caller, Guid id, Guid messageId, string? contentType, byte[] data, CancellationToken cancellationToken)
    {
        var ticket = await OwnAsync(caller, id, cancellationToken);
        var message = ticket.Messages.FirstOrDefault(m => m.Id == messageId && m.AuthorId == caller.UserId)
            ?? throw new NotFoundException("Message not found.");
        store.Add(TicketRecording.Create(message, contentType, data));
        await store.SaveAsync(cancellationToken);
    }

    public async Task<TicketRecording> RecordingAsync(Caller caller, Guid id, Guid messageId, CancellationToken cancellationToken)
    {
        var ticket = await GetAsync(caller, id, cancellationToken);
        return ticket.Messages.Any(m => m.Id == messageId) && await store.FindRecordingAsync(messageId, cancellationToken) is { } recording
            ? recording
            : throw new NotFoundException("Recording not found.");
    }

    /// <summary>What waits for support. Whoever looks here belongs to the team, and tickets can be handed to them.</summary>
    public async Task<IReadOnlyList<Ticket>> WaitingAsync(Caller caller, CancellationToken cancellationToken)
    {
        RequireSupport(caller);
        await store.SeenAsync(caller.UserId, caller.Name, time.GetUtcNow(), cancellationToken);
        return await store.WaitingAsync(cancellationToken);
    }

    public Task<IReadOnlyList<Ticket>> ForAdminAsync(Caller caller, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(caller);
        return caller.IsAdmin ? store.ForAdminAsync(cancellationToken) : throw new ForbiddenException("Only admins may do this.");
    }

    public Task<Page<Ticket>> HistoryAsync(Caller caller, bool everybody, string? search, int page, CancellationToken cancellationToken)
    {
        RequireSupport(caller);
        return store.HistoryAsync(everybody ? null : caller.UserId, search?.Trim(), Math.Max(1, page), HistoryPageSize, cancellationToken);
    }

    /// <summary>What the same person asked before, for the one who answers now.</summary>
    public async Task<IReadOnlyList<Ticket>> EarlierAsync(Caller caller, Ticket ticket, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(ticket);
        RequireSupport(caller);
        return [.. (await store.OwnedByAsync(ticket.OwnerId, cancellationToken)).Where(t => t.Id != ticket.Id)];
    }

    public async Task<Ticket> TakeAsync(Caller caller, Guid id, CancellationToken cancellationToken)
    {
        RequireSupport(caller);
        return await ChangeAsync(caller, id, t => t.Take(caller.UserId, time.GetUtcNow()), cancellationToken);
    }

    /// <summary>To a colleague, or with <c>null</c> back to everybody.</summary>
    public async Task<Ticket> HandOverAsync(Caller caller, Guid id, Guid? to, CancellationToken cancellationToken)
    {
        RequireSupport(caller);
        if (to is { } colleague && await store.FindColleagueAsync(colleague, cancellationToken) is null)
        {
            throw new DomainException("UnknownColleague", "Nobody of the support team has this id.");
        }

        return await ChangeAsync(caller, id, t => t.HandOver(caller.UserId, to, time.GetUtcNow()), cancellationToken);
    }

    public async Task<Ticket> MarkUrgentAsync(Caller caller, Guid id, bool urgent, CancellationToken cancellationToken)
    {
        RequireSupport(caller);
        return await ChangeAsync(caller, id, t => t.MarkUrgent(urgent), cancellationToken);
    }

    public async Task<Ticket> AskAdminAsync(Caller caller, Guid id, string question, CancellationToken cancellationToken)
    {
        RequireSupport(caller);
        return await ChangeAsync(caller, id, t => store.Add(t.AskAdmin(caller.UserId, caller.Name, question, time.GetUtcNow())), cancellationToken);
    }

    /// <summary>A note that only the team sees; an admin answers support with it.</summary>
    public async Task<Ticket> NoteAsync(Caller caller, Guid id, string text, CancellationToken cancellationToken)
    {
        RequireStaff(caller);
        return await ChangeAsync(
            caller,
            id,
            t =>
            {
                store.Add(t.Note(caller.UserId, caller.Name, text, time.GetUtcNow()));
                // An admin of the support team who holds the ticket is the one who has asked.
                if (caller.IsAdmin && t.AssigneeId != caller.UserId)
                {
                    t.AdminAnswered(time.GetUtcNow());
                }
            },
            cancellationToken);
    }

    public Guid? HolderFor(Caller caller, Ticket ticket) => ticket.HolderFor(caller.UserId, time.GetUtcNow());

    public Task<IReadOnlyList<Colleague>> ColleaguesAsync(Caller caller, CancellationToken cancellationToken)
    {
        RequireStaff(caller);
        return store.ColleaguesAsync(time.GetUtcNow() - Colleague.RememberedFor, cancellationToken);
    }

    public Task<SupportStats> StatsAsync(Caller caller, CancellationToken cancellationToken)
    {
        RequireStaff(caller);
        return store.StatsAsync(cancellationToken);
    }

    /// <summary>The person's tickets go. What they answered to others as support stays, without their name.</summary>
    public Task UserDeletedAsync(Guid userId, CancellationToken cancellationToken) => store.DeleteUserAsync(userId, time.GetUtcNow(), cancellationToken);

    /// <summary>An admin changed what the person may do; <paramref name="inTeam"/> says whether they answer people from now on.</summary>
    public Task TeamChangedAsync(Guid userId, bool inTeam, CancellationToken cancellationToken) =>
        inTeam ? store.JoinedTeamAsync(userId, cancellationToken) : store.LeftTeamAsync(userId, time.GetUtcNow(), cancellationToken);

    /// <summary>An admin without the support role, or one who was asked, does not take the ticket away from support.</summary>
    private static bool AnswersAsAdmin(Caller caller, Ticket ticket) =>
        caller.IsAdmin && (!caller.IsSupport || (ticket.WaitsForAdmin && ticket.AssigneeId != caller.UserId));

    private async Task<Ticket> OwnAsync(Caller caller, Guid id, CancellationToken cancellationToken)
    {
        var ticket = await GetAsync(caller, id, cancellationToken);
        return ticket.OwnerId == caller.UserId ? ticket : throw new NotFoundException($"Ticket {id} was not found.");
    }

    private async Task<Ticket> ChangeAsync(Caller caller, Guid id, Action<Ticket> change, CancellationToken cancellationToken)
    {
        var ticket = await GetAsync(caller, id, cancellationToken);
        if (ticket.OwnerId == caller.UserId)
        {
            throw new ForbiddenException("Somebody else of the team has to answer your own ticket.");
        }

        change(ticket);
        await store.SaveAsync(cancellationToken);
        return ticket;
    }

    private static void RequireStaff(Caller caller)
    {
        ArgumentNullException.ThrowIfNull(caller);
        if (!caller.IsStaff)
        {
            throw new ForbiddenException("Only support staff may do this.");
        }
    }

    private static void RequireSupport(Caller caller)
    {
        ArgumentNullException.ThrowIfNull(caller);
        if (!caller.IsSupport)
        {
            throw new ForbiddenException("Only the support team may do this.");
        }
    }
}
