using System.Security.Claims;
using System.Text.Json;
using SensePath.ServiceDefaults;
using SensePath.Support.Application;
using SensePath.Support.Domain;

namespace SensePath.Support.Api.Endpoints;

public sealed record OpenTicketRequest(string Subject, string Text);

public sealed record ReplyRequest(string Text);

public sealed record MessageResponse(Guid Id, string AuthorName, bool FromStaff, bool Mine, string Text, DateTimeOffset SentAt);

/// <param name="Status">"open" (waiting for support), "answered" (waiting for the user) or "closed".</param>
public sealed record TicketResponse(
    Guid Id,
    string Subject,
    string Status,
    Guid OwnerId,
    string OwnerName,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? ClosedAt,
    IReadOnlyList<MessageResponse> Messages);

public sealed record TicketSummaryResponse(
    Guid Id,
    string Subject,
    string Status,
    string OwnerName,
    int MessageCount,
    bool LastFromStaff,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record SupportStatsResponse(int Open, int Answered, int Closed, int Total);

internal static class SupportEndpoints
{
    public static IEndpointRouteBuilder MapSupportEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup(string.Empty).RequireAuthorization();
        var asking = app.MapGroup(string.Empty).RequireAnyRole(SiteRoles.User, SiteRoles.Helper, SiteRoles.Annotator);
        var staff = app.MapGroup("/staff").RequireAnyRole(SiteRoles.Support, SiteRoles.Admin);

        asking.MapPost("/tickets", async (OpenTicketRequest request, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            var ticket = await support.OpenAsync(caller, request.Subject, request.Text, ct);
            return Results.Created($"/tickets/{ticket.Id}", ToResponse(caller, ticket));
        });

        asking.MapGet("/tickets", async (ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
            (await support.MineAsync(user.ToCaller(), ct)).Select(ToSummary).ToList());

        api.MapGet("/tickets/{id:guid}", async (Guid id, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return ToResponse(caller, await support.GetAsync(caller, id, ct));
        });

        api.MapPost("/tickets/{id:guid}/messages", async (Guid id, ReplyRequest request, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return ToResponse(caller, await support.ReplyAsync(caller, id, request.Text, ct));
        });

        api.MapPost("/tickets/{id:guid}/close", async (Guid id, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return ToResponse(caller, await support.CloseAsync(caller, id, ct));
        });

        staff.MapGet("/tickets", async (string? status, ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            TicketStatus? filter = null;
            if (!string.IsNullOrEmpty(status))
            {
                if (!Enum.TryParse<TicketStatus>(status, ignoreCase: true, out var parsed))
                {
                    throw new DomainException("InvalidStatus", "Status must be open, answered or closed.");
                }

                filter = parsed;
            }

            return (await support.QueueAsync(user.ToCaller(), filter, ct)).Select(ToSummary).ToList();
        });

        staff.MapGet("/stats", async (ClaimsPrincipal user, SupportService support, CancellationToken ct) =>
        {
            var stats = await support.StatsAsync(user.ToCaller(), ct);
            return new SupportStatsResponse(stats.Open, stats.Answered, stats.Closed, stats.Total);
        });

        return app;
    }

    private static string Name(TicketStatus status) => JsonNamingPolicy.CamelCase.ConvertName(status.ToString());

    private static TicketResponse ToResponse(Caller caller, Ticket t) => new(
        t.Id,
        t.Subject,
        Name(t.Status),
        t.OwnerId,
        t.OwnerName,
        t.CreatedAt,
        t.UpdatedAt,
        t.ClosedAt,
        t.Messages.OrderBy(m => m.SentAt).Select(m => new MessageResponse(m.Id, m.AuthorName, m.FromStaff, m.AuthorId == caller.UserId, m.Text, m.SentAt)).ToList());

    private static TicketSummaryResponse ToSummary(Ticket t) => new(
        t.Id,
        t.Subject,
        Name(t.Status),
        t.OwnerName,
        t.Messages.Count,
        t.Messages.Count > 0 && t.Messages.OrderBy(m => m.SentAt).Last().FromStaff,
        t.CreatedAt,
        t.UpdatedAt);
}
