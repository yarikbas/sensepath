using System.Diagnostics;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using SensePath.Contracts.Common.V1;

namespace SensePath.Messaging;

/// <summary>Records an event to be published after the surrounding transaction commits.</summary>
public interface IEventOutbox
{
    /// <param name="topic">Kafka topic, e.g. <c>identity.user-events</c>.</param>
    /// <param name="key">Aggregate id; events with the same key are delivered in order.</param>
    /// <param name="payload">A Protobuf message from <c>service/contracts</c>.</param>
    void Add(string topic, string key, IMessage payload);
}

/// <summary>EF Core implementation: adds an <see cref="OutboxMessage"/> to the context; the caller's SaveChanges stores it.</summary>
public sealed class EventOutbox(DbContext db, TimeProvider clock) : IEventOutbox
{
    public void Add(string topic, string key, IMessage payload)
    {
        ArgumentNullException.ThrowIfNull(payload);
        var now = clock.GetUtcNow();
        var id = Guid.CreateVersion7(now);
        var envelope = new EventEnvelope
        {
            EventId = id.ToString(),
            EventType = payload.Descriptor.FullName,
            AggregateId = key,
            OccurredAt = Timestamp.FromDateTimeOffset(now),
            Traceparent = Activity.Current?.Id ?? string.Empty,
            Payload = Any.Pack(payload),
        };

        db.Set<OutboxMessage>().Add(new OutboxMessage
        {
            Id = id,
            Topic = topic,
            Key = key,
            Payload = envelope.ToByteArray(),
            OccurredAt = now,
        });
    }
}
