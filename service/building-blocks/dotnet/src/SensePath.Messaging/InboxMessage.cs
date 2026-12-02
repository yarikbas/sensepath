namespace SensePath.Messaging;

/// <summary>
/// An event this service has already handled. The key is (consumer, event id), so a redelivered
/// event is recognised and skipped: this is what makes consumers idempotent.
/// </summary>
public sealed class InboxMessage
{
    /// <summary>Who handled it; equals the Kafka consumer group, e.g. <c>catalog</c>.</summary>
    public required string Consumer { get; init; }

    public required string EventId { get; init; }

    public required string EventType { get; init; }

    public DateTimeOffset ProcessedAt { get; init; }
}
