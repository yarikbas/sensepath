using System.Text;
using Confluent.Kafka;
using Microsoft.Extensions.Options;

namespace SensePath.Messaging;

public sealed class KafkaOptions
{
    public const string SectionName = "Kafka";

    public string BootstrapServers { get; set; } = "localhost:9092";

    public string ClientId { get; set; } = "sensepath";
}

/// <summary>Kafka adapter: idempotent producer, waits for all in-sync replicas.</summary>
public sealed class KafkaMessagePublisher : IMessagePublisher, IDisposable
{
    private readonly IProducer<string, byte[]> _producer;

    public KafkaMessagePublisher(IOptions<KafkaOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);
        _producer = new ProducerBuilder<string, byte[]>(new ProducerConfig
        {
            BootstrapServers = options.Value.BootstrapServers,
            ClientId = options.Value.ClientId,
            Acks = Acks.All,
            EnableIdempotence = true,
            MessageTimeoutMs = 30_000,
        }).Build();
    }

    public async Task PublishAsync(OutgoingMessage message, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        var headers = new Headers();
        foreach (var (name, value) in message.Headers)
        {
            headers.Add(name, Encoding.UTF8.GetBytes(value));
        }

        try
        {
            await _producer.ProduceAsync(
                message.Topic,
                new Message<string, byte[]> { Key = message.Key, Value = message.Value, Headers = headers },
                cancellationToken);
        }
        catch (ProduceException<string, byte[]> e) when (e.Error.Code is ErrorCode.MsgSizeTooLarge or ErrorCode.RecordListTooLarge or ErrorCode.InvalidMsg or ErrorCode.InvalidRecord)
        {
            throw new MessageRefusedException(e.Error.Reason, e);
        }
    }

    public void Dispose()
    {
        _producer.Flush(TimeSpan.FromSeconds(5));
        _producer.Dispose();
    }
}
