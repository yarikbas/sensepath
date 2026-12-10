using SensePath.Billing.Application;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;

namespace SensePath.Billing.Infrastructure.Events;

/// <summary>identity's users (topic <c>identity.user-events</c>): each new user gets an account with a trial.</summary>
internal sealed class UserEventsHandler(BillingService billing) : IHandleEvent<UserRegistered>
{
    public Task HandleAsync(UserRegistered message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id) ? billing.UserRegisteredAsync(id, message.Email, cancellationToken) : Task.CompletedTask;
    }
}
