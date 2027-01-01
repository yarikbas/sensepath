using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;
using SensePath.Support.Application;

namespace SensePath.Support.Infrastructure.Events;

/// <summary>identity's <c>UserDeleted</c> (topic <c>identity.user-events</c>): the person's tickets go.</summary>
internal sealed class UserDeletedHandler(SupportService support) : IHandleEvent<UserDeleted>
{
    public Task HandleAsync(UserDeleted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id) ? support.UserDeletedAsync(id, cancellationToken) : Task.CompletedTask;
    }
}

/// <summary>
/// Somebody lost or got the role of support (identity's <c>UserRolesChanged</c>) or was blocked (<c>UserBlocked</c>):
/// a ticket must not wait for a person who cannot answer it.
/// </summary>
internal sealed class TeamHandler(SupportService support) : IHandleEvent<UserRolesChanged>, IHandleEvent<UserBlocked>
{
    private const string SupportRole = "support";

    public Task HandleAsync(UserRolesChanged message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return ChangedAsync(message.UserId, message.Roles.Contains(SupportRole), cancellationToken);
    }

    public Task HandleAsync(UserBlocked message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return ChangedAsync(message.UserId, inTeam: false, cancellationToken);
    }

    private Task ChangedAsync(string userId, bool inTeam, CancellationToken cancellationToken) =>
        Guid.TryParse(userId, out var id) ? support.TeamChangedAsync(id, inTeam, cancellationToken) : Task.CompletedTask;
}
