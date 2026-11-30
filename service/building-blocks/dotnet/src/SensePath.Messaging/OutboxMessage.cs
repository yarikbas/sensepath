namespace SensePath.Messaging;

/// <summary>
/// An event waiting to be published. Written in the same database transaction as the business change
/// (transactional outbox), so an event is published if and only if the change was committed.
/// </summary>
public sealed class OutboxMessage
{
    public Guid Id { get; init; }

    public required string Topic { get; init; }

    /// <summary>Kafka message key (the aggregate id): events of one aggregate stay in order.</summary>
    public required string Key { get; init; }

    /// <summary>Serialized <c>sensepath.common.v1.EventEnvelope</c>.</summary>
    public required byte[] Payload { get; init; }

    public DateTimeOffset OccurredAt { get; init; }

    public DateTimeOffset? PublishedAt { get; set; }

    public int Attempts { get; set; }

    public string? LastError { get; set; }
}
