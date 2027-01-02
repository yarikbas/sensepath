using SensePath.Catalog.Application;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Infrastructure.Events;

/// <summary>identity's <c>UserDeleted</c> (topic <c>identity.user-events</c>): photos, datasets, own classes and the consent go.</summary>
internal sealed class UserDeletedHandler(CatalogService catalog, CatalogDb db, TimeProvider clock) : IHandleEvent<UserDeleted>
{
    public async Task HandleAsync(UserDeleted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (Guid.TryParse(message.UserId, out var id))
        {
            await db.RememberDeletedAsync(id, clock.GetUtcNow(), cancellationToken);
            await catalog.DeleteUserAsync(id, cancellationToken);
        }
    }
}
