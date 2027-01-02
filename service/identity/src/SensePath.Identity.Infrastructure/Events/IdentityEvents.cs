using Google.Protobuf.WellKnownTypes;
using SensePath.Contracts.Identity.V1;
using SensePath.Identity.Application.Abstractions;
using SensePath.Messaging;

namespace SensePath.Identity.Infrastructure.Events;

/// <summary>Maps identity events to the Protobuf contracts and records them in the outbox.</summary>
internal sealed class IdentityEvents(IEventOutbox outbox, TimeProvider clock) : IIdentityEvents
{
    public const string UserEventsTopic = "identity.user-events";

    public void UserRegistered(UserAccount account)
    {
        ArgumentNullException.ThrowIfNull(account);
        outbox.Add(UserEventsTopic, account.Id.ToString(), new UserRegistered
        {
            UserId = account.Id.ToString(),
            Email = account.Email,
            DisplayName = account.DisplayName,
            PreferredLanguage = account.PreferredLanguage,
            RegisteredAt = Timestamp.FromDateTimeOffset(clock.GetUtcNow()),
        });
    }

    public void UserRolesChanged(Guid userId, IReadOnlyCollection<string> roles)
    {
        var changed = new UserRolesChanged { UserId = userId.ToString() };
        changed.Roles.AddRange(roles.Order(StringComparer.Ordinal));
        outbox.Add(UserEventsTopic, userId.ToString(), changed);
    }

    public void UserDeleted(Guid userId) => outbox.Add(UserEventsTopic, userId.ToString(), new UserDeleted
    {
        UserId = userId.ToString(),
        DeletedAt = Timestamp.FromDateTimeOffset(clock.GetUtcNow()),
    });

    public void UserBlocked(Guid userId, DateTimeOffset blockedAt) => outbox.Add(UserEventsTopic, userId.ToString(), new UserBlocked
    {
        UserId = userId.ToString(),
        BlockedAt = Timestamp.FromDateTimeOffset(blockedAt),
    });

    public void UserUnblocked(Guid userId, DateTimeOffset unblockedAt) => outbox.Add(UserEventsTopic, userId.ToString(), new UserUnblocked
    {
        UserId = userId.ToString(),
        UnblockedAt = Timestamp.FromDateTimeOffset(unblockedAt),
    });
}
