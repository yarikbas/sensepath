using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Time.Testing;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;

namespace SensePath.Messaging.Tests;

public sealed class OutboxTests(Containers containers)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 1, 9, 0, 0, TimeSpan.Zero));

    private static UserRegistered Registered(string id) => new() { UserId = id, Email = $"{id}@example.com", DisplayName = id, PreferredLanguage = "uk" };

    [Fact]
    public async Task Added_event_is_stored_as_an_envelope_with_type_key_time_and_trace()
    {
        var newDb = await containers.NewDatabaseAsync();
        using var activity = new Activity("register").SetIdFormat(ActivityIdFormat.W3C).Start();

        await using (var db = newDb())
        {
            new EventOutbox(db, _clock).Add("identity.user-events", "user-1", Registered("user-1"));
            await db.SaveChangesAsync(Ct);
        }

        await using var read = newDb();
        var row = await read.Set<OutboxMessage>().SingleAsync(Ct);
        row.Topic.ShouldBe("identity.user-events");
        row.Key.ShouldBe("user-1");
        row.PublishedAt.ShouldBeNull();

        var envelope = EventEnvelope.Parser.ParseFrom(row.Payload);
        envelope.EventId.ShouldBe(row.Id.ToString());
        envelope.EventType.ShouldBe("sensepath.identity.v1.UserRegistered");
        envelope.AggregateId.ShouldBe("user-1");
        envelope.OccurredAt.ToDateTimeOffset().ShouldBe(_clock.GetUtcNow());
        envelope.Traceparent.ShouldBe(activity.Id);
        envelope.Payload.Unpack<UserRegistered>().Email.ShouldBe("user-1@example.com");
    }

    [Fact]
    public async Task Event_disappears_with_a_rolled_back_transaction()
    {
        var newDb = await containers.NewDatabaseAsync();

        await using (var db = newDb())
        {
            await using var tx = await db.Database.BeginTransactionAsync(Ct);
            new EventOutbox(db, _clock).Add("identity.user-events", "user-1", Registered("user-1"));
            await db.SaveChangesAsync(Ct);
            await tx.RollbackAsync(Ct);
        }

        await using var read = newDb();
        (await read.Set<OutboxMessage>().CountAsync(Ct)).ShouldBe(0);
    }
}
