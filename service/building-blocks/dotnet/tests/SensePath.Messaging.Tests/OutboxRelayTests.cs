using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using SensePath.Contracts.Identity.V1;

namespace SensePath.Messaging.Tests;

public sealed class OutboxRelayTests(Containers containers)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 1, 9, 0, 0, TimeSpan.Zero));
    private readonly RecordingPublisher _publisher = new();

    private async Task<Func<TestDb>> SeedAsync(params string[] keys)
    {
        var newDb = await containers.NewDatabaseAsync();
        await using var db = newDb();
        var outbox = new EventOutbox(db, _clock);
        foreach (var key in keys)
        {
            outbox.Add("identity.user-events", key, new UserRegistered { UserId = key });
            _clock.Advance(TimeSpan.FromSeconds(1)); // distinct times keep the order explicit
        }

        await db.SaveChangesAsync(Ct);
        return newDb;
    }

    private OutboxRelayWorker<TestDb> Relay(Func<TestDb> newDb, int batchSize = 100) =>
        new(newDb, _publisher, new OutboxOptions { BatchSize = batchSize }, _clock, NullLogger.Instance);

    [Fact]
    public async Task Publishes_pending_events_in_order_and_marks_them()
    {
        var newDb = await SeedAsync("a", "b", "c");

        var published = await Relay(newDb).RelayBatchAsync(Ct);

        published.ShouldBe(3);
        _publisher.Published.Select(m => m.Key).ShouldBe(["a", "b", "c"]);
        var first = _publisher.Published.First();
        first.Topic.ShouldBe("identity.user-events");
        first.Headers["event-type"].ShouldBe("sensepath.identity.v1.UserRegistered");
        first.Headers.ShouldContainKey("event-id");

        await using var db = newDb();
        (await db.Set<OutboxMessage>().AllAsync(m => m.PublishedAt == _clock.GetUtcNow(), Ct)).ShouldBeTrue();
        (await Relay(newDb).RelayBatchAsync(Ct)).ShouldBe(0); // nothing is sent twice
    }

    [Fact]
    public async Task Stops_at_the_first_failure_so_order_is_kept_and_retries_later()
    {
        var newDb = await SeedAsync("a", "b", "c");
        _publisher.FailWhen = m => m.Key == "b";

        (await Relay(newDb).RelayBatchAsync(Ct)).ShouldBe(1);

        await using (var db = newDb())
        {
            var rows = await db.Set<OutboxMessage>().OrderBy(m => m.OccurredAt).ToListAsync(Ct);
            rows[0].PublishedAt.ShouldNotBeNull();
            rows[1].PublishedAt.ShouldBeNull();
            rows[1].Attempts.ShouldBe(1);
            rows[1].LastError!.ShouldContain("broker unavailable");
            rows[2].Attempts.ShouldBe(0);
        }

        _publisher.FailWhen = _ => false;
        (await Relay(newDb).RelayBatchAsync(Ct)).ShouldBe(2);
        _publisher.Published.Select(m => m.Key).ShouldBe(["a", "b", "c"]);
    }

    [Fact]
    public async Task Two_relays_running_at_once_never_publish_the_same_event_twice()
    {
        var newDb = await SeedAsync([.. Enumerable.Range(0, 20).Select(i => $"k{i:00}")]);
        _publisher.Delay = TimeSpan.FromMilliseconds(20);

        var counts = await Task.WhenAll(Relay(newDb, 5).RelayBatchAsync(Ct), Relay(newDb, 5).RelayBatchAsync(Ct));

        counts.Sum().ShouldBe(10);
        _publisher.Published.Select(m => m.Key).Distinct().Count().ShouldBe(10);
    }
}
