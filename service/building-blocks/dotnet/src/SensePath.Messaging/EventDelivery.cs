using System.Data.Common;
using System.Net.Sockets;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace SensePath.Messaging;

/// <summary>
/// Brings one event to its end: handled, skipped or set aside. It is retried in place, which keeps the
/// order of events with the same key. While the database or a neighbour is down the event waits; an event
/// that fails by itself goes to <c>dead_letters</c> after <see cref="InboxOptions.MaxAttempts"/> tries.
/// </summary>
internal sealed partial class EventDelivery<TDb>(
    IServiceScopeFactory scopes,
    EventHandlerRegistry registry,
    InboxOptions options,
    TimeProvider clock,
    ILogger logger)
    where TDb : DbContext
{
    // Service pods and their migrations start side by side: the table or column is about to appear.
    private const string UndefinedTable = "42P01";
    private const string UndefinedColumn = "42703";

    public async Task DeliverAsync(string topic, string? key, byte[] envelope, CancellationToken cancellationToken)
    {
        for (var ownFailures = 0; ;)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var processor = new InboxProcessor<TDb>(
                    scope.ServiceProvider.GetRequiredService<TDb>(), scope.ServiceProvider, registry, options.Consumer, clock);
                var outcome = await processor.ProcessAsync(envelope, cancellationToken);
                LogProcessed(logger, topic, key, outcome);
                return;
            }
#pragma warning disable CA1031 // Any handler or database failure is logged, then retried or set aside.
            catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
#pragma warning restore CA1031
            {
                if (!IsOutage(ex))
                {
                    ownFailures++;
                }

                LogHandleFailed(logger, ex, topic, key, ownFailures, options.MaxAttempts);
                if (ownFailures >= options.MaxAttempts && await TrySetAsideAsync(topic, key, envelope, ex, cancellationToken))
                {
                    return;
                }

                await Task.Delay(options.RetryDelay, clock, cancellationToken);
            }
        }
    }

    private async Task<bool> TrySetAsideAsync(string topic, string? key, byte[] envelope, Exception cause, CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<TDb>();
            var letter = DeadLetter.Create(DeadLetterStage.Handling, topic, key, envelope, cause, clock.GetUtcNow());
            db.Set<DeadLetter>().Add(letter);
            await db.SaveChangesAsync(cancellationToken);
            LogSetAside(logger, cause, letter.EventType, topic, key, letter.Id);
            return true;
        }
#pragma warning disable CA1031 // The event must not be lost: it is tried again instead.
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
#pragma warning restore CA1031
        {
            LogSetAsideFailed(logger, ex, topic, key);
            return false;
        }
    }

    /// <summary>Something around the event is down, so trying later helps.</summary>
    private static bool IsOutage(Exception exception)
    {
        for (var e = exception; e is not null; e = e.InnerException)
        {
            if (e is DbException { IsTransient: true } or DbException { SqlState: UndefinedTable or UndefinedColumn }
                or TimeoutException or SocketException or HttpRequestException or OperationCanceledException)
            {
                return true;
            }
        }

        return false;
    }

    [LoggerMessage(Level = LogLevel.Debug, Message = "{Topic} {Key}: {Outcome}")]
    private static partial void LogProcessed(ILogger logger, string topic, string? key, InboxResult outcome);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Handling an event of {Topic} (key {Key}) failed; own failures: {Failures} of {MaxAttempts}")]
    private static partial void LogHandleFailed(ILogger logger, Exception exception, string topic, string? key, int failures, int maxAttempts);

    [LoggerMessage(Level = LogLevel.Error, Message = "{EventType} of {Topic} (key {Key}) was set aside in dead_letters as {LetterId}")]
    private static partial void LogSetAside(ILogger logger, Exception exception, string eventType, string topic, string? key, Guid letterId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "An event of {Topic} (key {Key}) could not be set aside; trying it again")]
    private static partial void LogSetAsideFailed(ILogger logger, Exception exception, string topic, string? key);
}
