using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Infrastructure.Users;

internal sealed class UserDirectory(UserManager<ApplicationUser> userManager) : IUserDirectory
{
    public async Task<UserPage> ListAsync(string? search, int page, int pageSize, CancellationToken cancellationToken)
    {
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = userManager.Users.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var pattern = $"%{search.Trim()}%";
            query = query.Where(u => EF.Functions.ILike(u.Email!, pattern) || EF.Functions.ILike(u.DisplayName, pattern));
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
            items.Add(new UserAccount(user.Id, user.Email!, user.DisplayName, user.PreferredLanguage, [.. roles], user.EmailConfirmed, user.BlockedAt is not null));
        }

        return new UserPage(items, total, page, pageSize);
    }

    public async Task<SetRolesOutcome> SetRolesAsync(Guid userId, IReadOnlyCollection<string> roles, CancellationToken cancellationToken)
    {
        if (roles.Any(r => !Roles.IsKnown(r)))
        {
            return SetRolesOutcome.UnknownRole;
        }

        var user = await userManager.FindByIdAsync(userId.ToString());
        if (user is null)
        {
            return SetRolesOutcome.UserNotFound;
        }

        var current = await userManager.GetRolesAsync(user);
        await userManager.RemoveFromRolesAsync(user, current.Except(roles));
        await userManager.AddToRolesAsync(user, roles.Except(current));
        return SetRolesOutcome.Updated;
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
        return new UserStats(users, confirmed, byRole, registered);
    }
}
