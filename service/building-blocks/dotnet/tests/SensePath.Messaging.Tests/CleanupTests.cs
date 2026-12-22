using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Time.Testing;

namespace SensePath.Messaging.Tests;

public sealed class CleanupTests(Containers containers)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static readonly DateTimeOffset Now = new(2026, 12, 31, 9, 0, 0, TimeSpan.Zero);

    private static OutboxMessage Sent(string key, DateTimeOffset? publishedAt) =>
        new() { Id = Guid.NewGuid(), Topic = "t", Key = key, Payload = [1], OccurredAt = Now.AddDays(-100), PublishedAt = publishedAt };

    private static InboxMessage Handled(string eventId, DateTimeOffset at) =>
        new() { Consumer = "catalog", EventId = eventId, EventType = "x", ProcessedAt = at };

    private static DeadLetter Dead(string key, DateTimeOffset at) =>
        new() { Id = Guid.NewGuid(), Stage = DeadLetterStage.Handling, Topic = "t", Key = key, EventType = "x", Payload = [1], Error = "e", FailedAt = at };

    [Fact]
    public async Task Old_service_rows_go_away_and_waiting_or_recent_ones_stay()
    {
        var newDb = await containers.NewDatabaseAsync();
        await using (var db = newDb())
        {
            db.AddRange(Sent("old", Now.AddDays(-8)), Sent("recent", Now.AddDays(-6)), Sent("waiting", null));
            // Kafka can bring an event back for as long as it keeps it, so handled ones are remembered longer.
            db.AddRange(Handled("old", Now.AddDays(-31)), Handled("recent", Now.AddDays(-29)));
            db.AddRange(Dead("old", Now.AddDays(-31)), Dead("recent", Now.AddDays(-29)));
            await db.SaveChangesAsync(Ct);
        }

        var clock = new FakeTimeProvider(Now);
        using var host = Host(newDb, clock);
        await host.StartAsync(Ct);
        await UntilAsync(async db => await db.Set<DeadLetter>().CountAsync(Ct) == 1);
        await using (var db = newDb())
        {
            (await db.Set<OutboxMessage>().Select(m => m.Key).ToListAsync(Ct)).ShouldBe(["recent", "waiting"], ignoreOrder: true);
            (await db.Set<InboxMessage>().Select(m => m.EventId).ToListAsync(Ct)).ShouldBe(["recent"]);
            (await db.Set<DeadLetter>().Select(m => m.Key).ToListAsync(Ct)).ShouldBe(["recent"]);
        }

        // It keeps going: two days later the rest is old as well.
        clock.Advance(TimeSpan.FromDays(2));
        await UntilAsync(async db => !await db.Set<DeadLetter>().AnyAsync(Ct));
        await host.StopAsync(Ct);

        async Task UntilAsync(Func<TestDb, Task<bool>> done)
        {
            for (var i = 0; i < 100; i++)
            {
                clock.Advance(TimeSpan.FromMinutes(1));
                await using var db = newDb();
                if (await done(db))
                {
                    return;
                }

                await Task.Delay(100, Ct);
            }

            Assert.Fail("The cleanup did not happen.");
        }
    }

    private static IHost Host(Func<TestDb> newDb, TimeProvider clock)
    {
        var builder = Microsoft.Extensions.Hosting.Host.CreateEmptyApplicationBuilder(new HostApplicationBuilderSettings());
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["Outbox:Enabled"] = "false", ["Inbox:Enabled"] = "false" });
        builder.Services.AddSingleton(clock);
        builder.Services.AddSingleton<MigrationState>();
        builder.Services.AddScoped(_ => newDb());
        builder.Services.AddEventOutbox<TestDb>(builder.Configuration);
        builder.Services.AddEventInbox<TestDb>(builder.Configuration);
        var host = builder.Build();
        host.Services.GetServices<IHostedService>().OfType<PeriodicJob<MessageCleanup<TestDb>>>().ShouldHaveSingleItem();
        return host;
    }
}
