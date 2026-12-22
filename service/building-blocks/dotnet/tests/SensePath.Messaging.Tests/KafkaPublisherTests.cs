using System.Text;
using Confluent.Kafka;
using Microsoft.Extensions.Options;

namespace SensePath.Messaging.Tests;

public sealed class KafkaPublisherTests(Containers containers)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Message_reaches_kafka_with_key_value_and_headers()
    {
        var topic = $"test-{Guid.NewGuid():N}";
        using var publisher = new KafkaMessagePublisher(Options.Create(new KafkaOptions { BootstrapServers = containers.Kafka.GetBootstrapAddress() }));

        await publisher.PublishAsync(
            new OutgoingMessage(topic, "user-1", [1, 2, 3], new Dictionary<string, string> { ["event-type"] = "x.v1.Y", ["traceparent"] = "00-abc-def-01" }),
            Ct);

        using var consumer = new ConsumerBuilder<string, byte[]>(new ConsumerConfig
        {
            BootstrapServers = containers.Kafka.GetBootstrapAddress(),
            GroupId = "test",
            AutoOffsetReset = AutoOffsetReset.Earliest,
        }).Build();
        consumer.Subscribe(topic);
        var result = consumer.Consume(TimeSpan.FromSeconds(30));

        result.ShouldNotBeNull();
        result.Message.Key.ShouldBe("user-1");
        result.Message.Value.ShouldBe([1, 2, 3]);
        Encoding.UTF8.GetString(result.Message.Headers.GetLastBytes("event-type")).ShouldBe("x.v1.Y");
        Encoding.UTF8.GetString(result.Message.Headers.GetLastBytes("traceparent")).ShouldBe("00-abc-def-01");
    }

    [Fact]
    public async Task Message_kafka_will_never_take_is_told_apart_from_an_outage()
    {
        using var publisher = new KafkaMessagePublisher(Options.Create(new KafkaOptions { BootstrapServers = containers.Kafka.GetBootstrapAddress() }));
        var tooLarge = new OutgoingMessage($"test-{Guid.NewGuid():N}", "user-1", new byte[2_000_000], new Dictionary<string, string>());

        await Should.ThrowAsync<MessageRefusedException>(() => publisher.PublishAsync(tooLarge, Ct));
    }
}
