namespace SensePath.Training.Domain;

/// <summary>
/// An account an admin has blocked (copied from identity.user-events). While it is here, the owner's
/// connected training computers are refused, even though their key is still valid. Removed on unblock.
/// </summary>
public sealed class BlockedOwner
{
    private BlockedOwner()
    {
    }

    public Guid UserId { get; private set; }

    public DateTimeOffset BlockedAt { get; private set; }

    public static BlockedOwner Since(Guid userId, DateTimeOffset blockedAt) =>
        new() { UserId = userId, BlockedAt = blockedAt };
}
