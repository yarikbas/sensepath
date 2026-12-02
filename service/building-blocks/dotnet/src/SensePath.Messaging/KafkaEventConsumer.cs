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
}

/// <summary>
/// Kafka adapter that feeds <see cref="InboxProcessor{TDb}"/>. Offsets are committed only after an
/// event was handled (or recognised as a duplicate), so a crash means redelivery, never loss.
/// A failing event is retried in place, which keeps the order of events with the same key.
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
        }).Build();
        consumer.Subscribe(options.Topics);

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

                await HandleUntilDoneAsync(result, options, stoppingToken);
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

    private async Task HandleUntilDoneAsync(ConsumeResult<string, byte[]> result, InboxOptions options, CancellationToken stoppingToken)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var processor = new InboxProcessor<TDb>(
                    scope.ServiceProvider.GetRequiredService<TDb>(), scope.ServiceProvider, registry, options.Consumer, clock);
                var outcome = await processor.ProcessAsync(result.Message.Value, stoppingToken);
                LogProcessed(logger, result.Topic, result.Partition.Value, result.Offset.Value, outcome);
                return;
            }
#pragma warning disable CA1031 // Any handler or database failure is logged and retried.
            catch (Exception ex) when (ex is not OperationCanceledException)
#pragma warning restore CA1031
            {
                LogHandleFailed(logger, ex, result.Topic, result.Partition.Value, result.Offset.Value, attempt);
                await Task.Delay(options.RetryDelay, clock, stoppingToken);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Debug, Message = "{Topic}[{Partition}]@{Offset}: {Outcome}")]
    private static partial void LogProcessed(ILogger logger, string topic, int partition, long offset, InboxResult outcome);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Handling {Topic}[{Partition}]@{Offset} failed (attempt {Attempt}); retrying")]
    private static partial void LogHandleFailed(ILogger logger, Exception exception, string topic, int partition, long offset, int attempt);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Kafka consume error: {Reason}")]
    private static partial void LogConsumeFailed(ILogger logger, Exception exception, string reason);
}
