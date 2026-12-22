namespace SensePath.Identity.Application.Abstractions;

/// <summary>
/// Port: integration events of the identity service. Recorded in the transactional outbox and
/// published to Kafka (<c>identity.user-events</c>) only after the transaction commits.
/// </summary>
public interface IIdentityEvents
{
    void UserRegistered(UserAccount account);

    /// <summary>Tells every service to delete what it keeps about the person.</summary>
    void UserDeleted(Guid userId);
}
