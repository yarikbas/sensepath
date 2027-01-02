using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using SensePath.ServiceDefaults;
using SensePath.Support.Application;
using SensePath.Support.Domain;

namespace SensePath.Support.Api.Endpoints;

/// <param name="Urgent">The device does not work at all.</param>
public sealed record OpenTicketRequest(string Subject, string Text, bool Urgent = false);

public sealed record ReplyRequest(string Text);

public sealed record RateRequest(bool Helped);

/// <param name="To">A colleague, or <c>null</c>: back to everybody.</param>
public sealed record HandOverRequest(Guid? To);

public sealed record UrgentRequest(bool Urgent);

/// <param name="Internal">A note of the team; the owner of the ticket never gets it.</param>
/// <param name="Spoken">There is a recording at <c>/tickets/{id}/messages/{id}/recording</c>.</param>
public sealed record MessageResponse(Guid Id, string AuthorName, bool FromStaff, bool Mine, string Text, DateTimeOffset SentAt, bool Internal, bool Spoken);

/// <summary>What only the team sees.</summary>
/// <param name="AdminQuestion"><c>none</c>, <c>waiting</c> or <c>answered</c>.</param>
/// <param name="Earlier">What the same person asked before. Empty for an admin, who sees only this ticket.</param>
public sealed record StaffView(Guid? AssigneeId, string? AssigneeName, bool Mine, string AdminQuestion, IReadOnlyList<TicketSummaryResponse> Earlier);

/// <param name="Status">"open" (waiting for support), "answered" (waiting for the user) or "closed".</param>
/// <param name="Helped">What the owner said after the end; <c>null</c> until they do.</param>
public sealed record TicketResponse(
    Guid Id,
    string Subject,
    string Status,
    bool Urgent,
    Guid OwnerId,
    string OwnerName,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? ClosedAt,
    bool? Helped,
    IReadOnlyList<MessageResponse> Messages,
    StaffView? Staff);

public sealed record TicketSummaryResponse(
    Guid Id,
    string Subject,
    string Status,
    bool Urgent,
    string OwnerName,
    int MessageCount,
    bool LastFromStaff,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    bool? Helped);

/// <summary>A row of the team's list.</summary>
public sealed record StaffTicketResponse(TicketSummaryResponse Ticket, string LastText, Guid? AssigneeId, string? AssigneeName, bool Mine, string AdminQuestion);

public sealed record StaffTicketPage(IReadOnlyList<StaffTicketResponse> Items, int Total, int Page, int PageSize);

public sealed record ColleagueResponse(Guid Id, string Name);

public sealed record SupportStatsResponse(int Open, int Answered, int Closed, int Total, int Urgent, int WaitingForAdmin, int Helped, int NotHelped);

internal static class SupportEndpoints
{
    private const int MaxExcerpt = 160;

    public static IEndpointRouteBuilder MapSupportEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup(string.Empty).RequireAuthorization();
        var asking = app.MapGroup(string.Empty).RequireAnyRole(SiteRoles.User, SiteRoles.Helper, SiteRoles.Annotator);

        asking.MapPost("/tickets", async (OpenTicketRequest request, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            var ticket = await support.OpenAsync(caller, request.Subject, request.Text, request.Urgent, ct);
            return Results.Created($"/tickets/{ticket.Id}", await ToResponseAsync(caller, ticket, support, ct));
        });

        asking.MapGet("/tickets", async (ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
            (await support.MineAsync(user.ToCaller(), ct)).Select(ToSummary).ToList());

        api.MapGet("/tickets/{id:guid}", async (Guid id, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return await ToResponseAsync(caller, await support.GetAsync(caller, id, ct), support, ct);
        });

        api.MapPost("/tickets/{id:guid}/messages", async (Guid id, ReplyRequest request, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return await ToResponseAsync(caller, await support.ReplyAsync(caller, id, request.Text, ct), support, ct);
        });

        api.MapPost("/tickets/{id:guid}/close", async (Guid id, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return await ToResponseAsync(caller, await support.CloseAsync(caller, id, ct), support, ct);
        });

        api.MapPost("/tickets/{id:guid}/helped", async (Guid id, RateRequest request, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return await ToResponseAsync(caller, await support.RateAsync(caller, id, request.Helped, ct), support, ct);
        });

        // The body is the sound itself.
        api.MapPut("/tickets/{id:guid}/messages/{messageId:guid}/recording", async (Guid id, Guid messageId, HttpRequest request, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            await support.AttachAsync(user.ToCaller(), id, messageId, request.ContentType, await ReadAsync(request, ct), ct);
            return Results.NoContent();
        });

        api.MapGet("/tickets/{id:guid}/messages/{messageId:guid}/recording", async (Guid id, Guid messageId, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var recording = await support.RecordingAsync(user.ToCaller(), id, messageId, ct);
            return Results.Bytes(recording.Data, recording.ContentType);
        });

        MapStaff(app.MapGroup("/staff"));
        return app;
    }

    private static void MapStaff(RouteGroupBuilder staff)
    {
        var team = staff.MapGroup(string.Empty).RequireAnyRole(SiteRoles.Support);
        var both = staff.MapGroup(string.Empty).RequireAnyRole(SiteRoles.Support, SiteRoles.Admin);

        team.MapGet("/tickets", async (ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return await ToRowsAsync(caller, await support.WaitingAsync(caller, ct), support, ct);
        });

        staff.MapGet("/tickets/for-admin", async (ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return await ToRowsAsync(caller, await support.ForAdminAsync(caller, ct), support, ct);
        }).RequireAnyRole(SiteRoles.Admin);

        team.MapGet("/tickets/history", async (bool? everybody, string? search, int? page, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            var found = await support.HistoryAsync(caller, everybody ?? false, search, page ?? 1, ct);
            return new StaffTicketPage(await ToRowsAsync(caller, found.Items, support, ct), found.Total, Math.Max(1, page ?? 1), SupportService.HistoryPageSize);
        });

        MapChange(team, "/tickets/{id:guid}/take", (support, caller, id, ct) => support.TakeAsync(caller, id, ct));
        MapChange<HandOverRequest>(team, "/tickets/{id:guid}/hand-over", (support, caller, id, r, ct) => support.HandOverAsync(caller, id, r.To, ct));
        MapChange<UrgentRequest>(team, "/tickets/{id:guid}/urgent", (support, caller, id, r, ct) => support.MarkUrgentAsync(caller, id, r.Urgent, ct));
        MapChange<ReplyRequest>(team, "/tickets/{id:guid}/ask-admin", (support, caller, id, r, ct) => support.AskAdminAsync(caller, id, r.Text, ct));
        MapChange<ReplyRequest>(both, "/tickets/{id:guid}/notes", (support, caller, id, r, ct) => support.NoteAsync(caller, id, r.Text, ct));

        team.MapGet("/colleagues", async (ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return (await support.ColleaguesAsync(caller, ct)).Where(c => c.Id != caller.UserId).Select(c => new ColleagueResponse(c.Id, c.Name)).ToList();
        });

        both.MapGet("/stats", async (ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var s = await support.StatsAsync(user.ToCaller(), ct);
            return new SupportStatsResponse(s.Open, s.Answered, s.Closed, s.Total, s.Urgent, s.WaitingForAdmin, s.Helped, s.NotHelped);
        });
    }

    private static void MapChange(RouteGroupBuilder group, string path, Func<SupportService, Caller, Guid, CancellationToken, Task<Ticket>> change) =>
        group.MapPost(path, async (Guid id, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return await ToResponseAsync(caller, await change(support, caller, id, ct), support, ct);
        });

    private static void MapChange<TRequest>(RouteGroupBuilder group, string path, Func<SupportService, Caller, Guid, TRequest, CancellationToken, Task<Ticket>> change)
        where TRequest : class
    {
        // Named here and not in the call: the ASP.NET analyzer fails on a lambda with a generic parameter.
        var answer = async (Guid id, TRequest request, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return await ToResponseAsync(caller, await change(support, caller, id, request, ct), support, ct);
        };
        group.MapPost(path, answer);
    }

    /// <summary>Reads no more than one byte over the limit, so a huge body does not fill the memory.</summary>
    private static async Task<byte[]> ReadAsync(HttpRequest request, CancellationToken ct)
    {
        using var data = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while (data.Length <= TicketRecording.MaxBytes && (read = await request.Body.ReadAsync(buffer, ct)) > 0)
        {
            data.Write(buffer, 0, read);
        }

        return data.ToArray();
    }

    private static string Name(TicketStatus status) => JsonNamingPolicy.CamelCase.ConvertName(status.ToString());

    private static string AdminQuestion(Ticket t) => t.AdminAskedAt is null ? "none" : t.WaitsForAdmin ? "waiting" : "answered";

    private static async Task<TicketResponse> ToResponseAsync(Caller caller, Ticket t, SupportService support, CancellationToken ct)
    {
        StaffView? view = null;
        if (caller.IsStaff && t.OwnerId != caller.UserId)
        {
            var earlier = caller.IsSupport ? await support.EarlierAsync(caller, t, ct) : [];
            var holder = support.HolderFor(caller, t);
            var name = (await support.ColleaguesAsync(caller, ct)).FirstOrDefault(c => c.Id == holder)?.Name;
            view = new StaffView(holder, name, holder == caller.UserId, AdminQuestion(t), [.. earlier.Select(ToSummary)]);
        }

        return new TicketResponse(
            t.Id,
            t.Subject,
            Name(t.Status),
            t.Urgent,
            t.OwnerId,
            t.OwnerName,
            t.CreatedAt,
            t.UpdatedAt,
            t.ClosedAt,
            t.Helped,
            [.. t.Messages
                .Where(m => view is not null || !m.Internal)
                .OrderBy(m => m.SentAt)
                .Select(m => new MessageResponse(m.Id, m.AuthorName, m.FromStaff, m.AuthorId == caller.UserId, m.Text, m.SentAt, m.Internal, m.Spoken))],
            view);
    }

    private static async Task<IReadOnlyList<StaffTicketResponse>> ToRowsAsync(Caller caller, IReadOnlyList<Ticket> tickets, SupportService support, CancellationToken ct)
    {
        var names = (await support.ColleaguesAsync(caller, ct)).ToDictionary(c => c.Id, c => c.Name);
        return [.. tickets.Select(t =>
        {
            var holder = support.HolderFor(caller, t);
            return new StaffTicketResponse(
                ToSummary(t),
                Excerpt(Shown(t).LastOrDefault()?.Text ?? string.Empty),
                holder,
                holder is { } id ? names.GetValueOrDefault(id) : null,
                holder == caller.UserId,
                AdminQuestion(t));
        })];
    }

    /// <summary>An emoji may be several characters: it stays whole or goes whole.</summary>
    internal static string Excerpt(string text) =>
        text.Length > MaxExcerpt ? text[..StringInfo.ParseCombiningCharacters(text).Last(start => start <= MaxExcerpt)] + "…" : text;

    private static List<TicketMessage> Shown(Ticket t) => [.. t.Messages.Where(m => !m.Internal).OrderBy(m => m.SentAt)];

    private static TicketSummaryResponse ToSummary(Ticket t)
    {
        var messages = Shown(t);
        return new TicketSummaryResponse(
            t.Id,
            t.Subject,
            Name(t.Status),
            t.Urgent,
            t.OwnerName,
            messages.Count,
            messages.Count > 0 && messages[^1].FromStaff,
            t.CreatedAt,
            t.UpdatedAt,
            t.Helped);
    }
}
