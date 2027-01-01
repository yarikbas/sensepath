using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Messaging;
using SensePath.ServiceDefaults;

namespace SensePath.Identity.Infrastructure.Users;

internal sealed class UserDirectory(UserManager<ApplicationUser> userManager, IdentityDb db, IIdentityEvents events, TimeProvider clock) : IUserDirectory
{
    public async Task<UserPage> ListAsync(string? search, string? role, bool annotatorRequests, int page, int pageSize, CancellationToken cancellationToken)
    {
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = userManager.Users.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            // An address has "_" often, and it must not mean "any letter".
            var pattern = $"%{search.Trim().Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal)}%";
            query = query.Where(u => EF.Functions.ILike(u.Email!, pattern, "\\") || EF.Functions.ILike(u.DisplayName, pattern, "\\"));
        }

        if (role is not null)
        {
            query = query.Where(u => db.UserRoles.Any(given => given.UserId == u.Id && db.Roles.Any(r => r.Id == given.RoleId && r.Name == role)));
        }

        if (annotatorRequests)
        {
            query = query.Where(u => u.AnnotatorRequest == AnnotatorRequest.Waiting);
        }

        var total = await query.CountAsync(cancellationToken);
        var users = await query
            .OrderBy(u => u.Email)
            .Skip((int)Math.Min((page - 1L) * pageSize, int.MaxValue))
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        var items = new List<UserAccount>(users.Count);
        foreach (var user in users)
        {
            var roles = await userManager.GetRolesAsync(user);
            items.Add(new UserAccount(user.Id, user.Email!, user.DisplayName, user.PreferredLanguage, [.. roles], user.EmailConfirmed, user.BlockedAt is not null, user.RegisteredAt, user.AnnotatorRequest));
        }

        return new UserPage(items, total, page, pageSize);
    }

    public async Task<IReadOnlyDictionary<Guid, string>> NamesAsync(IReadOnlyCollection<Guid> ids, CancellationToken cancellationToken) =>
        await userManager.Users.AsNoTracking()
            .Where(u => ids.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.DisplayName == "" ? u.Email! : u.DisplayName, cancellationToken);

    public async Task<SetRolesOutcome> SetRolesAsync(Guid adminId, Guid userId, IReadOnlyCollection<string> roles, CancellationToken cancellationToken)
    {
        if (roles.Any(r => !Roles.IsKnown(r)))
        {
            return SetRolesOutcome.UnknownRole;
        }

        if (roles.Count == 0)
        {
            return SetRolesOutcome.NoRole;
        }

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        if (!await db.LockAsAdminAsync(adminId, cancellationToken))
        {
            return SetRolesOutcome.NotAdmin;
        }

        var user = await userManager.FindByIdAsync(userId.ToString());
        if (user is null)
        {
            return SetRolesOutcome.UserNotFound;
        }

        var current = await userManager.GetRolesAsync(user);
        var (given, taken) = (roles.Except(current).Order(StringComparer.Ordinal).ToList(), current.Except(roles).Order(StringComparer.Ordinal).ToList());
        if (given.Count + taken.Count == 0)
        {
            return SetRolesOutcome.Updated;
        }

        if (given.Contains(Roles.Annotator))
        {
            user.AnnotatorRequest = null; // saved with the roles
        }

        db.Add(AdminAction.Now(clock, adminId, "rolesChanged", user.Email!, string.Join(' ', [.. given.Select(r => $"+{r}"), .. taken.Select(r => $"-{r}")])));
        events.UserRolesChanged(userId, roles);
        var changed = await userManager.RemoveFromRolesAsync(user, taken);
        if (changed.Succeeded)
        {
            changed = await userManager.AddToRolesAsync(user, given);
        }

        if (!changed.Succeeded)
        {
            return SetRolesOutcome.Conflict;
        }

        await transaction.CommitAsync(cancellationToken);
        return SetRolesOutcome.Updated;
    }

    public async Task<bool> DeclineAnnotatorAsync(Guid adminId, Guid userId, CancellationToken cancellationToken)
    {
        if (await db.Users.SingleOrDefaultAsync(u => u.Id == userId && u.AnnotatorRequest == AnnotatorRequest.Waiting, cancellationToken) is not { } user)
        {
            return false;
        }

        user.AnnotatorRequest = AnnotatorRequest.Declined;
        db.Add(AdminAction.Now(clock, adminId, "annotatorDeclined", user.Email!));
        await db.SaveChangesAsync(cancellationToken);
        return true;
    }

    public async Task<SetRolesOutcome> ChooseRolesAsync(Guid userId, IReadOnlyCollection<string> roles, CancellationToken cancellationToken)
    {
        if (roles.Any(r => !Roles.SelfChosen.Contains(r)))
        {
            return SetRolesOutcome.UnknownRole;
        }

        var user = await userManager.FindByIdAsync(userId.ToString());
        if (user is null)
        {
            return SetRolesOutcome.UserNotFound;
        }

        var current = await userManager.GetRolesAsync(user);
        if (roles.Count == 0 && current.All(Roles.SelfChosen.Contains))
        {
            return SetRolesOutcome.NoRole;
        }

        // Only the difference, so a role an admin takes away at this moment does not come back.
        var added = await userManager.AddToRolesAsync(user, roles.Except(current));
        var removed = added.Succeeded
            ? await userManager.RemoveFromRolesAsync(user, current.Intersect(Roles.SelfChosen).Except(roles))
            : added;
        return removed.Succeeded ? SetRolesOutcome.Updated : SetRolesOutcome.Conflict;
    }

    public async Task<UserStats> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var users = await userManager.Users.CountAsync(cancellationToken);
        var confirmed = await userManager.Users.CountAsync(u => u.EmailConfirmed, cancellationToken);
        var byRole = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var role in Roles.All)
        {
            byRole[role] = (await userManager.GetUsersInRoleAsync(role)).Count;
        }

        var registered = await userManager.Users.Where(u => u.RegisteredAt >= since).Select(u => u.RegisteredAt).ToListAsync(cancellationToken);
        return new UserStats(
            users,
            confirmed,
            byRole,
            registered,
            await userManager.Users.CountAsync(u => u.BlockedAt != null, cancellationToken),
            await userManager.Users.CountAsync(u => u.AnnotatorRequest == AnnotatorRequest.Waiting, cancellationToken),
            await db.DeadLettersAsync(cancellationToken));
    }
}
