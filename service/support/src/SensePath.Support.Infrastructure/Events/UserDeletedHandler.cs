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
