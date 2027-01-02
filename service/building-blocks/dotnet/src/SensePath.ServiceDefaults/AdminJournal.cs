using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;

namespace SensePath.ServiceDefaults;

/// <summary>What an admin did and to whom or what. Every service keeps the actions done in it; nobody changes them later.</summary>
/// <param name="Kind">A stable word the web app translates, e.g. <c>rolesChanged</c>.</param>
/// <param name="Subject">The e-mail of a person or the name of a model, as it was then.</param>
/// <param name="Details">What changed, or the reason given.</param>
public sealed record AdminAction(Guid Id, DateTimeOffset At, Guid AdminId, string Kind, string Subject, string? Details)
{
    public const int MaxTextLength = 1000;

    public static AdminAction Now(TimeProvider clock, Guid adminId, string kind, string subject, string? details = null)
    {
        ArgumentNullException.ThrowIfNull(clock);
        var now = clock.GetUtcNow();
        return new(Guid.CreateVersion7(now), now, adminId, kind, subject, details);
    }
}

public sealed record AdminActionResponse(DateTimeOffset At, Guid AdminId, string Kind, string Subject, string? Details);

public static class AdminJournalExtensions
{
    /// <summary>One answer has so many; the page asks for older ones with <c>before</c>.</summary>
    public const int PageSize = 100;

    public static ModelBuilder AddAdminJournal(this ModelBuilder model)
    {
        ArgumentNullException.ThrowIfNull(model);
        return model.Entity<AdminAction>(a =>
        {
            a.ToTable("admin_actions");
            a.HasKey(x => x.Id);
            a.Property(x => x.Id).ValueGeneratedNever();
            a.Property(x => x.Kind).HasMaxLength(50);
            a.Property(x => x.Subject).HasMaxLength(AdminAction.MaxTextLength);
            a.Property(x => x.Details).HasMaxLength(AdminAction.MaxTextLength);
            a.HasIndex(x => x.At);
        });
    }

    /// <summary><c>GET /admin/journal?before=</c>: the newest actions first, or the newest of those done before a moment.</summary>
    public static IEndpointConventionBuilder MapAdminJournal<TDb>(this IEndpointRouteBuilder app)
        where TDb : DbContext
    {
        var answer = async (DateTimeOffset? before, [FromServices] TDb db, CancellationToken ct) =>
        {
            // Postgres takes times only in UTC.
            var end = before?.ToUniversalTime();
            return await db.Set<AdminAction>().AsNoTracking().Where(a => end == null || a.At < end).OrderByDescending(a => a.At).Take(PageSize)
                .Select(a => new AdminActionResponse(a.At, a.AdminId, a.Kind, a.Subject, a.Details)).ToListAsync(ct);
        };
        return app.MapGet("/admin/journal", answer).RequireAnyRole(SiteRoles.Admin).WithTags("Admin");
    }
}
