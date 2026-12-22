using SensePath.Catalog.Application;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.Infrastructure.Events;

/// <summary>identity's <c>UserDeleted</c> (topic <c>identity.user-events</c>): photos, datasets, own classes and the consent go.</summary>
internal sealed class UserDeletedHandler(CatalogService catalog) : IHandleEvent<UserDeleted>
{
    public Task HandleAsync(UserDeleted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id) ? catalog.DeleteUserAsync(id, cancellationToken) : Task.CompletedTask;
    }
}
