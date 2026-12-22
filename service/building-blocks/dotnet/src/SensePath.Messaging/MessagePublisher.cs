namespace SensePath.Messaging;

public sealed record OutgoingMessage(string Topic, string Key, byte[] Value, IReadOnlyDictionary<string, string> Headers);

/// <summary>The broker will never take this message (e.g. it is too large), so sending it again is useless.</summary>
public sealed class MessageRefusedException : Exception
{
    public MessageRefusedException()
    {
    }

    public MessageRefusedException(string message)
        : base(message)
    {
    }

    public MessageRefusedException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}

/// <summary>Port to the message broker (Kafka adapter; Azure Event Hubs speaks the same protocol).</summary>
public interface IMessagePublisher
{
    /// <exception cref="MessageRefusedException">The message can never be sent.</exception>
    Task PublishAsync(OutgoingMessage message, CancellationToken cancellationToken);
}
