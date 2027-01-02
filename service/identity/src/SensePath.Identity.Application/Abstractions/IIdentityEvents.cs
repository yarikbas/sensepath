namespace SensePath.Identity.Application.Abstractions;

/// <summary>
/// Port: integration events of the identity service. Recorded in the transactional outbox and
/// published to Kafka (<c>identity.user-events</c>) only after the transaction commits.
/// </summary>
public interface IIdentityEvents
{
    void UserRegistered(UserAccount account);

    /// <summary>Tells services that remember who belongs to the team which roles the person has from now on.</summary>
    void UserRolesChanged(Guid userId, IReadOnlyCollection<string> roles);

    /// <summary>Tells every service to delete what it keeps about the person.</summary>
    void UserDeleted(Guid userId);

    /// <summary>
    /// Tells services that hold the person's long-lived credentials to stop honouring them. <paramref name="blockedAt"/>
    /// is when the block took effect, so a later unblock is never mistaken for an older event.
    /// </summary>
    void UserBlocked(Guid userId, DateTimeOffset blockedAt);

    /// <summary>
    /// Tells those services they may honour the person's credentials again. <paramref name="unblockedAt"/> is when
    /// the unblock took effect, read under the same row lock as a block, so the two order by the way they commit.
    /// </summary>
    void UserUnblocked(Guid userId, DateTimeOffset unblockedAt);
}
