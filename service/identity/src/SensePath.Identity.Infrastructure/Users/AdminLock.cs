using Microsoft.EntityFrameworkCore;
using SensePath.Identity.Domain;
using SensePath.Identity.Infrastructure.Persistence;

namespace SensePath.Identity.Infrastructure.Users;

internal static class AdminLock
{
    private const long Key = 0x41444D494E; // any number of its own

    /// <summary>
    /// One change by an admin at a time, until the transaction ends; then whether this person still is an admin.
    /// Nobody can take the role from themselves, so whoever passes here stays one, and the site keeps an admin.
    /// </summary>
    public static async Task<bool> LockAsAdminAsync(this IdentityDb db, Guid userId, CancellationToken cancellationToken)
    {
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({Key})", cancellationToken);
        return await db.Users.AnyAsync(
            u => u.Id == userId && u.BlockedAt == null && db.UserRoles.Any(given => given.UserId == u.Id && db.Roles.Any(r => r.Id == given.RoleId && r.Name == Roles.Admin)),
            cancellationToken);
    }
}
