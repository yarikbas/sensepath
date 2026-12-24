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

    /// <summary>Tells services that hold the person's long-lived credentials to stop honouring them.</summary>
    void UserBlocked(Guid userId);

    /// <summary>Tells those services they may honour the person's credentials again.</summary>
    void UserUnblocked(Guid userId);
}
