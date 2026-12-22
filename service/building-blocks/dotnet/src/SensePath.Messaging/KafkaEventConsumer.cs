using Confluent.Kafka;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace SensePath.Messaging;

public sealed class InboxOptions
{
    public const string SectionName = "Inbox";

    /// <summary>Turn off in tests that do not need a broker.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>Consumer name: the Kafka consumer group and the inbox key, e.g. <c>catalog</c>.</summary>
    public string Consumer { get; set; } = string.Empty;

    /// <summary>Topics to subscribe to, e.g. <c>identity.user-events</c>.</summary>
    public IList<string> Topics { get; } = [];

    /// <summary>Pause before handling a failed event again.</summary>
    public TimeSpan RetryDelay { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>
    /// How often an event may fail by itself before it is set aside in <c>dead_letters</c>. An outage of the
    /// database or of a neighbour does not count: then the event waits.
    /// </summary>
    public int MaxAttempts { get; set; } = 5;
}

/// <summary>
/// Kafka adapter that feeds <see cref="EventDelivery{TDb}"/>. Offsets are committed only after an event
/// was handled, recognised as a duplicate or set aside, so a crash means redelivery, never loss.
/// </summary>
public sealed partial class KafkaEventConsumer<TDb>(
    IServiceScopeFactory scopes,
    EventHandlerRegistry registry,
    IOptions<InboxOptions> inboxOptions,
    IOptions<KafkaOptions> kafkaOptions,
    TimeProvider clock,
    ILogger<KafkaEventConsumer<TDb>> logger) : BackgroundService
    where TDb : DbContext
{
    protected override Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var options = inboxOptions.Value;
        if (!options.Enabled)
        {
            return Task.CompletedTask;
        }

        if (string.IsNullOrWhiteSpace(options.Consumer) || options.Topics.Count == 0)
        {
            throw new InvalidOperationException("Inbox:Consumer and Inbox:Topics must be configured.");
        }

        // Consume() blocks, so the loop gets its own thread instead of holding up host start.
        return Task.Factory.StartNew(() => ConsumeLoopAsync(options, stoppingToken), stoppingToken, TaskCreationOptions.LongRunning, TaskScheduler.Default).Unwrap();
    }

    private async Task ConsumeLoopAsync(InboxOptions options, CancellationToken stoppingToken)
    {
        using var consumer = new ConsumerBuilder<string, byte[]>(new ConsumerConfig
        {
            BootstrapServers = kafkaOptions.Value.BootstrapServers,
            ClientId = kafkaOptions.Value.ClientId,
            GroupId = options.Consumer,
            EnableAutoCommit = false,
            AutoOffsetReset = AutoOffsetReset.Earliest,
            // On a new cluster a topic appears with its first event, often after this consumer has started. The
            // default is 5 minutes, and the first photo of a new site would wait that long.
            TopicMetadataRefreshIntervalMs = 10_000,
        }).Build();
        consumer.Subscribe(options.Topics);
        var delivery = new EventDelivery<TDb>(scopes, registry, options, clock, logger);

        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                ConsumeResult<string, byte[]> result;
                try
                {
                    result = consumer.Consume(stoppingToken);
                }
                catch (ConsumeException ex) when (!ex.Error.IsFatal)
                {
                    LogConsumeFailed(logger, ex, ex.Error.Reason);
                    continue;
                }

                await delivery.DeliverAsync(result.Topic, result.Message.Key, result.Message.Value ?? [], stoppingToken);
                consumer.Commit(result);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
        finally
        {
            consumer.Close();
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Kafka consume error: {Reason}")]
    private static partial void LogConsumeFailed(ILogger logger, Exception exception, string reason);
}
