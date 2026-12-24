namespace SensePath.Training.Domain;

/// <summary>
/// The block state of an account, copied from identity.user-events. The row is kept after an unblock
/// (a tombstone) so that a late, out-of-order event cannot flip the state back: <see cref="EffectiveAt"/>
/// is the time of the last transition applied, and any event older than it is ignored. While
/// <see cref="Blocked"/> is true the owner's connected training computers are refused, even though their key is still valid.
/// </summary>
public sealed class BlockedOwner
{
    private BlockedOwner()
    {
    }

    public Guid UserId { get; private set; }

    public bool Blocked { get; private set; }

    /// <summary>When the last transition applied here happened, per identity's clock.</summary>
    public DateTimeOffset EffectiveAt { get; private set; }

    public static BlockedOwner At(Guid userId, bool blocked, DateTimeOffset effectiveAt) =>
        new() { UserId = userId, Blocked = blocked, EffectiveAt = effectiveAt };

    /// <summary>
    /// Applies a transition only if it is at least as recent as the last one applied. An older event
    /// (events can be published out of order by parallel outbox relays) is ignored, so the newest
    /// transition always wins regardless of arrival order.
    /// </summary>
    public void Apply(bool blocked, DateTimeOffset at)
    {
        if (at < EffectiveAt)
        {
            return;
        }

        Blocked = blocked;
        EffectiveAt = at;
    }
}
