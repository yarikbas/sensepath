using SensePath.Billing.Application;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;

namespace SensePath.Billing.Infrastructure.Events;

/// <summary>identity's users (topic <c>identity.user-events</c>): each new user gets an account with a trial, a deleted one loses it.</summary>
internal sealed class UserEventsHandler(BillingService billing) : IHandleEvent<UserRegistered>, IHandleEvent<UserDeleted>
{
    public Task HandleAsync(UserRegistered message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id) ? billing.UserRegisteredAsync(id, message.Email, cancellationToken) : Task.CompletedTask;
    }

    public Task HandleAsync(UserDeleted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id) ? billing.UserDeletedAsync(id, cancellationToken) : Task.CompletedTask;
    }
}
