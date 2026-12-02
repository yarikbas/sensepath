using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using SensePath.Contracts.Common.V1;

namespace SensePath.Messaging;

public enum InboxResult
{
    /// <summary>The handler ran and its changes were committed.</summary>
    Handled,

    /// <summary>This consumer had already handled the event; nothing was done.</summary>
    Duplicate,

    /// <summary>No handler is registered for the event type.</summary>
    Ignored,
}

public static class InboxProcessor
{
    /// <summary>OpenTelemetry source of the consumer spans; add it with <c>tracing.AddSource(...)</c>.</summary>
    public const string ActivitySourceName = "SensePath.Messaging";

    internal static readonly ActivitySource Source = new(ActivitySourceName);
}

/// <summary>
/// Idempotent consumer: in one transaction it checks <c>inbox_messages</c>, runs the handler and
/// records the event as handled. If the handler fails nothing is stored, so the event is retried;
/// if the event comes again after success it is skipped.
/// </summary>
public sealed class InboxProcessor<TDb>(
    TDb db,
    IServiceProvider services,
    EventHandlerRegistry registry,
    string consumer,
    TimeProvider clock)
    where TDb : DbContext
{
    public async Task<InboxResult> ProcessAsync(byte[] envelopeBytes, CancellationToken cancellationToken)
    {
        var envelope = EventEnvelope.Parser.ParseFrom(envelopeBytes);
        if (!registry.TryGet(envelope.EventType, out var dispatch))
        {
            return InboxResult.Ignored;
        }

        ActivityContext.TryParse(envelope.Traceparent, null, out var parent);
        using var activity = InboxProcessor.Source.StartActivity($"{envelope.EventType} process", ActivityKind.Consumer, parent);
        activity?.SetTag("messaging.system", "kafka");
        activity?.SetTag("messaging.consumer.group.name", consumer);
        activity?.SetTag("messaging.message.id", envelope.EventId);

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var inbox = db.Set<InboxMessage>();
        if (await inbox.AnyAsync(m => m.Consumer == consumer && m.EventId == envelope.EventId, cancellationToken))
        {
            activity?.SetTag("sensepath.inbox.duplicate", true);
            return InboxResult.Duplicate;
        }

        try
        {
            inbox.Add(new InboxMessage
            {
                Consumer = consumer,
                EventId = envelope.EventId,
                EventType = envelope.EventType,
                ProcessedAt = clock.GetUtcNow(),
            });
            var context = new EventContext(envelope.EventId, envelope.AggregateId, envelope.OccurredAt.ToDateTimeOffset());
            await dispatch(services, envelope.Payload, context, cancellationToken);
            await db.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }
        catch
        {
            // Forget the half-done work so a retry with the same DbContext starts clean.
            db.ChangeTracker.Clear();
            throw;
        }

        return InboxResult.Handled;
    }
}
