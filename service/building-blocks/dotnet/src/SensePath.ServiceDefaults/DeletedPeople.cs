using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace SensePath.ServiceDefaults;

/// <summary>
/// An account that is gone. An access token outlives it by minutes and an event by days, and neither may bring
/// anything of the person back. Only the id is kept, and it belongs to nobody any more.
/// </summary>
public sealed record DeletedPerson(Guid UserId, DateTimeOffset At);

public static class DeletedPeopleExtensions
{
    /// <summary>Longer than any token lives and than Kafka keeps an event.</summary>
    private static readonly TimeSpan Kept = TimeSpan.FromDays(30);

    /// <summary>Adds the <c>deleted_people</c> table to a service's own database.</summary>
    public static ModelBuilder AddDeletedPeople(this ModelBuilder model)
    {
        ArgumentNullException.ThrowIfNull(model);
        return model.Entity<DeletedPerson>(p =>
        {
            p.ToTable("deleted_people");
            p.HasKey(x => x.UserId);
            p.Property(x => x.UserId).ValueGeneratedNever();
        });
    }

    /// <summary>For the handler of <c>UserDeleted</c>, in its transaction. The caller saves.</summary>
    public static async Task RememberDeletedAsync(this DbContext db, Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(db);
        var old = now - Kept;
        await db.Set<DeletedPerson>().Where(p => p.At < old).ExecuteDeleteAsync(cancellationToken);
        if (!await db.IsDeletedAsync(userId, cancellationToken))
        {
            db.Add(new DeletedPerson(userId, now));
        }
    }

    public static Task<bool> IsDeletedAsync(this DbContext db, Guid userId, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(db);
        return db.Set<DeletedPerson>().AnyAsync(p => p.UserId == userId, cancellationToken);
    }

    /// <summary>A token of a deleted account gets a 401 like one that has run out. Goes after <c>UseAuthentication</c>.</summary>
    public static IApplicationBuilder UseDeletedPeople<TDb>(this IApplicationBuilder app)
        where TDb : DbContext =>
        app.Use(async (context, next) =>
        {
            if (context.User.Identity?.IsAuthenticated == true
                && Guid.TryParse(context.User.FindFirst("sub")?.Value, out var id)
                && await context.RequestServices.GetRequiredService<TDb>().IsDeletedAsync(id, context.RequestAborted))
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return;
            }

            await next(context);
        });
}
