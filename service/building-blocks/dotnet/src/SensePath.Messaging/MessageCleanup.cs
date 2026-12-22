using Microsoft.EntityFrameworkCore;

namespace SensePath.Messaging;

/// <summary>
/// Deletes service rows nobody needs any more. Events carry personal data (a new user's email address),
/// so they must not stay in the database for ever.
/// </summary>
internal sealed class MessageCleanup<TDb>(TDb db, TimeProvider clock)
    where TDb : DbContext
{
    public static readonly TimeSpan Interval = TimeSpan.FromHours(1);

    private static readonly TimeSpan SentAge = TimeSpan.FromDays(7);

    /// <summary>Longer than Kafka keeps events (7 days, on a quiet topic up to 14), so a repeated one is still recognised.</summary>
    private static readonly TimeSpan HandledAge = TimeSpan.FromDays(30);

    private static readonly TimeSpan DeadAge = TimeSpan.FromDays(30);

    public async Task CleanAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var (sent, handled, dead) = (now - SentAge, now - HandledAge, now - DeadAge);
        if (db.Model.FindEntityType(typeof(OutboxMessage)) is not null)
        {
            await db.Set<OutboxMessage>().Where(m => m.PublishedAt < sent).ExecuteDeleteAsync(cancellationToken);
        }

        if (db.Model.FindEntityType(typeof(InboxMessage)) is not null)
        {
            await db.Set<InboxMessage>().Where(m => m.ProcessedAt < handled).ExecuteDeleteAsync(cancellationToken);
        }

        await db.Set<DeadLetter>().Where(l => l.FailedAt < dead).ExecuteDeleteAsync(cancellationToken);
    }
}
