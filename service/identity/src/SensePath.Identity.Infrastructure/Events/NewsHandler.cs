using SensePath.Contracts.Devices.V1;
using SensePath.Contracts.Support.V1;
using SensePath.Identity.Application.News;
using SensePath.Messaging;

namespace SensePath.Identity.Infrastructure.Events;

/// <summary>What happened in the other services and the person waits for (topics <c>devices.configuration-events</c> and <c>support.ticket-events</c>): send a letter.</summary>
internal sealed class NewsHandler(NewsLetters letters) : IHandleEvent<ConfigurationTrained>, IHandleEvent<TicketAnswered>
{
    public Task HandleAsync(ConfigurationTrained message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.OwnerId, out var owner) && Guid.TryParse(message.ConfigurationId, out var configuration)
            ? letters.ModelLearnedAsync(owner, configuration, message.Name, message.Demo, cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(TicketAnswered message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.OwnerId, out var owner) && Guid.TryParse(message.TicketId, out var ticket)
            ? letters.SupportAnsweredAsync(owner, ticket, message.Subject, message.Answer, cancellationToken)
            : Task.CompletedTask;
    }
}
