using Microsoft.EntityFrameworkCore;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Infrastructure.Persistence;

/// <summary>
/// Re-emits <c>UserBlocked</c> for every account that is already blocked. Services that began refusing a blocked
/// owner's long-lived credentials only after those accounts were blocked (devices, training) have no record of them,
/// so on upgrade they would keep honouring their keys until an admin blocked them again. This replays the state.
/// Idempotent: it uses each account's stored block time, so repeating it changes nothing in the time-guarded,
/// deduplicating consumers.
/// </summary>
internal sealed class BlockBackfill(IdentityDb db, IIdentityEvents events)
{
    public async Task<int> RunAsync(CancellationToken cancellationToken)
    {
        var blocked = await db.Users
            .Where(u => u.BlockedAt != null)
            .Select(u => new { u.Id, u.BlockedAt })
            .ToListAsync(cancellationToken);

        foreach (var user in blocked)
        {
            events.UserBlocked(user.Id, user.BlockedAt!.Value);
        }

        if (blocked.Count > 0)
        {
            await db.SaveChangesAsync(cancellationToken);
        }

        return blocked.Count;
    }
}
