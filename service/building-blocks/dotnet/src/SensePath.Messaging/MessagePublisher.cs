namespace SensePath.Messaging;

public sealed record OutgoingMessage(string Topic, string Key, byte[] Value, IReadOnlyDictionary<string, string> Headers);

/// <summary>Port to the message broker (Kafka adapter; Azure Event Hubs speaks the same protocol).</summary>
public interface IMessagePublisher
{
    Task PublishAsync(OutgoingMessage message, CancellationToken cancellationToken);
}
