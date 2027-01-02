using System.Net.Sockets;
using Google.Protobuf;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using SensePath.Contracts.Identity.V1;

namespace SensePath.Messaging.Tests;

public sealed class DeadLetterTests(Containers containers)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 1, 9, 0, 0, TimeSpan.Zero));

    private static byte[] Registered(string eventId) =>
        InboxTests.Envelope(eventId, new UserRegistered { UserId = "user-1", Email = $"{eventId}@example.com" });

    private async Task<(EventDelivery<TestDb> Delivery, Func<TestDb> NewDb)> SetUpAsync(Action<int> onAttempt)
    {
        var newDb = await containers.NewDatabaseAsync();
        var attempts = 0;
        var services = new ServiceCollection()
            .AddScoped(_ => newDb())
            .AddSingleton(new NoteWriter.Callback((_, _) => onAttempt(++attempts)))
            .AddScoped<IHandleEvent<UserRegistered>, NoteWriter>()
            .BuildServiceProvider();
        var options = new InboxOptions { Consumer = "catalog", MaxAttempts = 3, RetryDelay = TimeSpan.FromMilliseconds(1) };
        var delivery = new EventDelivery<TestDb>(
            services.GetRequiredService<IServiceScopeFactory>(), new EventHandlerRegistry().Add<UserRegistered>(), options, TimeProvider.System, NullLogger.Instance);
        return (delivery, newDb);
    }

    [Fact]
    public async Task Event_that_can_never_be_handled_is_set_aside_so_the_next_one_gets_its_turn()
    {
        var attempts = 0;
        var (delivery, newDb) = await SetUpAsync(attempt =>
        {
            attempts = attempt;
            throw new InvalidOperationException("this photo does not exist");
        });

        await delivery.DeliverAsync("identity.user-events", "user-1", Registered("e-1"), Ct);

        attempts.ShouldBe(3);
        await using var db = newDb();
        (await db.Set<InboxMessage>().AnyAsync(Ct)).ShouldBeFalse();
        var letter = await db.Set<DeadLetter>().SingleAsync(Ct);
        letter.Stage.ShouldBe(DeadLetterStage.Handling);
        letter.Topic.ShouldBe("identity.user-events");
        letter.Key.ShouldBe("user-1");
        letter.EventType.ShouldBe("sensepath.identity.v1.UserRegistered");
        letter.Payload.ShouldBe(Registered("e-1"));
        letter.Error.ShouldContain("this photo does not exist");
        letter.FailedAt.ShouldBe(DateTimeOffset.UtcNow, TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task A_long_error_with_an_emoji_at_its_end_is_stored_and_the_letter_is_counted()
    {
        var (delivery, newDb) = await SetUpAsync(_ => throw new LongErrorException());

        await delivery.DeliverAsync("identity.user-events", "user-1", Registered("e-1"), Ct);

        await using var db = newDb();
        (await db.Set<DeadLetter>().SingleAsync(Ct)).Error.Length.ShouldBe(DeadLetter.MaxErrorLength - 1);
        (await db.DeadLettersAsync(Ct)).ShouldBe(1);
    }

    private sealed class LongErrorException : Exception
    {
        public override string ToString() => new string('a', DeadLetter.MaxErrorLength - 1) + "😀";
    }

    [Fact]
    public async Task Bytes_that_are_not_an_event_are_set_aside_too()
    {
        var (delivery, newDb) = await SetUpAsync(_ => { });

        await delivery.DeliverAsync("identity.user-events", null, [255, 255, 255], Ct);

        await using var db = newDb();
        var letter = await db.Set<DeadLetter>().SingleAsync(Ct);
        letter.EventType.ShouldBeEmpty();
        letter.Key.ShouldBeEmpty();
    }

    public static TheoryData<Exception> OutagesThatPass() =>
    [
        new HttpRequestException("storage is restarting"),
        new InvalidOperationException("wrapped", new SocketException((int)SocketError.ConnectionRefused)),
        new TimeoutException(),
        new PostgresException("starting up", "FATAL", "FATAL", PostgresErrorCodes.CannotConnectNow),
        new PostgresException("relation does not exist", "ERROR", "ERROR", PostgresErrorCodes.UndefinedTable), // migrations still run
    ];

    [Theory]
    [MemberData(nameof(OutagesThatPass))]
    public async Task While_the_database_or_a_neighbour_is_down_the_event_waits_however_long_it_takes(Exception outage)
    {
        var (delivery, newDb) = await SetUpAsync(attempt =>
        {
            if (attempt <= 10)
            {
                throw outage;
            }
        });

        await delivery.DeliverAsync("identity.user-events", "user-1", Registered("e-1"), Ct);

        await using var db = newDb();
        (await db.Set<DeadLetter>().AnyAsync(Ct)).ShouldBeFalse();
        (await db.Set<Note>().SingleAsync(Ct)).Text.ShouldBe("e-1@example.com");
    }

    [Fact]
    public async Task Event_is_not_dropped_when_it_cannot_be_set_aside()
    {
        Func<TestDb>? newDb = null;
        var (delivery, created) = await SetUpAsync(attempt =>
        {
            if (attempt == 1)
            {
                Rename("dead_letters", "away");
            }
            else if (attempt == 6)
            {
                Rename("away", "dead_letters");
                return;
            }

            throw new InvalidOperationException("still broken");
        });
        newDb = created;

        await delivery.DeliverAsync("identity.user-events", "user-1", Registered("e-1"), Ct);

        await using var db = newDb();
        (await db.Set<Note>().CountAsync(Ct)).ShouldBe(1);
        (await db.Set<DeadLetter>().AnyAsync(Ct)).ShouldBeFalse();

        void Rename(string from, string to)
        {
            using var other = newDb!();
            other.Database.ExecuteSqlRaw($"ALTER TABLE \"{other.Schema}\".\"{from}\" RENAME TO \"{to}\"");
        }
    }

    [Fact]
    public async Task Event_set_aside_can_be_sent_again_after_the_fix()
    {
        var broken = true;
        var (delivery, newDb) = await SetUpAsync(_ =>
        {
            if (broken)
            {
                throw new InvalidOperationException("bug");
            }
        });
        await delivery.DeliverAsync("identity.user-events", "user-1", Registered("e-1"), Ct);
        broken = false;

        // The statement from the README.
        await using var db = newDb();
        await db.Database.ExecuteSqlRawAsync($"""
            INSERT INTO "{db.Schema}".outbox_messages ("Id", "Topic", "Key", "Payload", "OccurredAt", "Attempts")
            SELECT "Id", "Topic", "Key", "Payload", now(), 0 FROM "{db.Schema}".dead_letters;
            DELETE FROM "{db.Schema}".dead_letters;
            """, Ct);
        var publisher = new RecordingPublisher();
        await new OutboxRelayWorker<TestDb>(newDb, publisher, new OutboxOptions(), _clock, NullLogger.Instance).RelayBatchAsync(Ct);
        var again = publisher.Published.ShouldHaveSingleItem();
        await delivery.DeliverAsync(again.Topic, again.Key, again.Value, Ct);

        (await db.Set<Note>().CountAsync(Ct)).ShouldBe(1);
        (await db.Set<DeadLetter>().AnyAsync(Ct)).ShouldBeFalse();
    }

    [Fact]
    public async Task Event_the_broker_refuses_for_good_is_set_aside_and_the_rest_go_out()
    {
        var newDb = await containers.NewDatabaseAsync();
        await using (var seed = newDb())
        {
            var outbox = new EventOutbox(seed, _clock);
            foreach (var key in new[] { "a", "b", "c" })
            {
                outbox.Add("identity.user-events", key, new UserRegistered { UserId = key });
                _clock.Advance(TimeSpan.FromSeconds(1));
            }

            await seed.SaveChangesAsync(Ct);
        }

        var publisher = new RecordingPublisher { RefuseWhen = m => m.Key == "b" };

        var published = await new OutboxRelayWorker<TestDb>(newDb, publisher, new OutboxOptions(), _clock, NullLogger.Instance).RelayBatchAsync(Ct);

        published.ShouldBe(2);
        publisher.Published.Select(m => m.Key).ShouldBe(["a", "c"]);
        await using var db = newDb();
        (await db.Set<OutboxMessage>().CountAsync(Ct)).ShouldBe(2);
        var letter = await db.Set<DeadLetter>().SingleAsync(Ct);
        letter.Stage.ShouldBe(DeadLetterStage.Sending);
        letter.Key.ShouldBe("b");
        letter.EventType.ShouldBe("sensepath.identity.v1.UserRegistered");
        letter.Error.ShouldContain("too large");
    }
}
