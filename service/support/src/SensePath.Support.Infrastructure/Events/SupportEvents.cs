using Google.Protobuf.WellKnownTypes;
using SensePath.Contracts.Support.V1;
using SensePath.Messaging;
using SensePath.Support.Application;
using SensePath.Support.Domain;

namespace SensePath.Support.Infrastructure.Events;

/// <summary>Announces answers through the outbox; identity knows the address and sends the letter.</summary>
internal sealed class SupportEvents(IEventOutbox outbox) : ISupportEvents
{
    public const string TicketTopic = "support.ticket-events";

    public void TicketAnswered(Ticket ticket, TicketMessage answer)
    {
        ArgumentNullException.ThrowIfNull(ticket);
        ArgumentNullException.ThrowIfNull(answer);
        outbox.Add(TicketTopic, ticket.Id.ToString(), new TicketAnswered
        {
            TicketId = ticket.Id.ToString(),
            OwnerId = ticket.OwnerId.ToString(),
            Subject = ticket.Subject,
            Answer = answer.Text,
            AnsweredAt = Timestamp.FromDateTimeOffset(answer.SentAt),
        });
    }
}
