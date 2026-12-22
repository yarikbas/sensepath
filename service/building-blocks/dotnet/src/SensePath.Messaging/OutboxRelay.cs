using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SensePath.Contracts.Common.V1;

namespace SensePath.Messaging;

public sealed class OutboxOptions
{
    public const string SectionName = "Outbox";

    /// <summary>Turn off in tests or in a replica that must not publish.</summary>
    public bool Enabled { get; set; } = true;

    public int BatchSize { get; set; } = 100;

    public TimeSpan PollInterval { get; set; } = TimeSpan.FromSeconds(1);
}

/// <summary>
/// Moves committed events from <c>outbox_messages</c> to the broker. Rows are locked with
/// <c>FOR UPDATE SKIP LOCKED</c>, so several replicas can relay at once without double publishing.
/// A failure stops the batch, so later events never overtake an earlier one. Only an event the broker
/// refuses for good is set aside, because it would hold back everything after it.
/// </summary>
public sealed partial class OutboxRelayWorker<TDb>(
    Func<TDb> createDb,
    IMessagePublisher publisher,
    OutboxOptions options,
    TimeProvider clock,
    ILogger logger)
    where TDb : DbContext
{
    public async Task<int> RelayBatchAsync(CancellationToken cancellationToken)
    {
        await using var db = createDb();
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);

        var batch = await db.Set<OutboxMessage>()
            .FromSqlRaw(PendingQuery(db, options.BatchSize))
            .ToListAsync(cancellationToken);

        var published = 0;
        foreach (var message in batch)
        {
            try
            {
                await publisher.PublishAsync(ToOutgoing(message), cancellationToken);
                message.PublishedAt = clock.GetUtcNow();
                published++;
            }
            catch (MessageRefusedException ex)
            {
                var letter = DeadLetter.Create(DeadLetterStage.Sending, message.Topic, message.Key, message.Payload, ex, clock.GetUtcNow());
                db.Add(letter);
                db.Remove(message);
                LogRefused(logger, ex, letter.EventType, message.Topic, letter.Id);
            }
#pragma warning disable CA1031 // Any broker failure is recorded and retried on the next poll.
            catch (Exception ex) when (ex is not OperationCanceledException)
#pragma warning restore CA1031
            {
                message.Attempts++;
                message.LastError = DeadLetter.Shorten(ex.Message);
                LogPublishFailed(logger, ex, message.Id, message.Topic, message.Attempts);
                break;
            }
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return published;
    }

    private static string PendingQuery(DbContext db, int batchSize)
    {
        var entity = db.Model.FindEntityType(typeof(OutboxMessage))
            ?? throw new InvalidOperationException("Call modelBuilder.AddOutbox() in OnModelCreating.");
        var sql = db.GetService<ISqlGenerationHelper>();
        var table = StoreObjectIdentifier.Table(entity.GetTableName()!, entity.GetSchema());
        string Column(string property) => sql.DelimitIdentifier(entity.FindProperty(property)!.GetColumnName(table)!);

        return $"SELECT * FROM {sql.DelimitIdentifier(table.Name, table.Schema)} " +
               $"WHERE {Column(nameof(OutboxMessage.PublishedAt))} IS NULL " +
               $"ORDER BY {Column(nameof(OutboxMessage.OccurredAt))}, {Column(nameof(OutboxMessage.Id))} " +
               $"LIMIT {batchSize} FOR UPDATE SKIP LOCKED";
    }

    private static OutgoingMessage ToOutgoing(OutboxMessage message)
    {
        var envelope = EventEnvelope.Parser.ParseFrom(message.Payload);
        var headers = new Dictionary<string, string>
        {
            ["event-id"] = envelope.EventId,
            ["event-type"] = envelope.EventType,
            ["content-type"] = "application/x-protobuf",
        };
        if (!string.IsNullOrEmpty(envelope.Traceparent))
        {
            headers["traceparent"] = envelope.Traceparent;
        }

        return new OutgoingMessage(message.Topic, message.Key, message.Payload, headers);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Publishing outbox message {MessageId} to {Topic} failed (attempt {Attempt})")]
    private static partial void LogPublishFailed(ILogger logger, Exception exception, Guid messageId, string topic, int attempt);

    [LoggerMessage(Level = LogLevel.Error, Message = "{EventType} for {Topic} was refused by the broker and set aside in dead_letters as {LetterId}")]
    private static partial void LogRefused(ILogger logger, Exception exception, string eventType, string topic, Guid letterId);
}

/// <summary>Hosts <see cref="OutboxRelayWorker{TDb}"/>: relays while there is work, otherwise sleeps for <c>PollInterval</c>. Starts after the migrations.</summary>
public sealed partial class OutboxRelayService<TDb>(
    IServiceScopeFactory scopes,
    IMessagePublisher publisher,
    MigrationState migrations,
    IOptions<OutboxOptions> options,
    TimeProvider clock,
    ILogger<OutboxRelayService<TDb>> logger) : BackgroundService
    where TDb : DbContext
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Value.Enabled)
        {
            return;
        }

        await migrations.WaitAsync(stoppingToken); // before them there is no table to read

        while (!stoppingToken.IsCancellationRequested)
        {
            var published = 0;
            try
            {
                using var scope = scopes.CreateScope();
                var worker = new OutboxRelayWorker<TDb>(
                    () => scope.ServiceProvider.GetRequiredService<TDb>(), publisher, options.Value, clock, logger);
                published = await worker.RelayBatchAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
#pragma warning disable CA1031 // e.g. the database is restarting: try again after the poll interval.
            catch (Exception ex)
#pragma warning restore CA1031
            {
                LogRelayFailed(logger, ex);
            }

            if (published < options.Value.BatchSize)
            {
                await Task.Delay(options.Value.PollInterval, clock, stoppingToken).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Outbox relay iteration failed")]
    private static partial void LogRelayFailed(ILogger logger, Exception exception);
}
