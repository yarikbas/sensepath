using System.Diagnostics;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;

namespace SensePath.Messaging.Tests;

public sealed class InboxTests(Containers containers)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 1, 9, 0, 0, TimeSpan.Zero));

    internal static byte[] Envelope(string eventId, IMessage payload, string traceparent = "") => new EventEnvelope
    {
        EventId = eventId,
        EventType = payload.Descriptor.FullName,
        AggregateId = "user-1",
        OccurredAt = Timestamp.FromDateTimeOffset(new DateTimeOffset(2026, 12, 1, 8, 0, 0, TimeSpan.Zero)),
        Traceparent = traceparent,
        Payload = Any.Pack(payload),
    }.ToByteArray();

    private static UserRegistered Registered(string email) => new() { UserId = "user-1", Email = email };

    private async Task<(ServiceProvider Services, Func<TestDb> NewDb)> SetUpAsync(Action<UserRegistered, EventContext>? onHandle = null)
    {
        var newDb = await containers.NewDatabaseAsync();
        var services = new ServiceCollection()
            .AddScoped(_ => newDb())
            .AddSingleton(new NoteWriter.Callback(onHandle ?? ((_, _) => { })))
            .AddScoped<IHandleEvent<UserRegistered>, NoteWriter>()
            .BuildServiceProvider();
        return (services, newDb);
    }

    private async Task<InboxResult> ProcessAsync(IServiceProvider services, byte[] envelope)
    {
        var registry = new EventHandlerRegistry().Add<UserRegistered>();
        await using var scope = services.CreateAsyncScope();
        var processor = new InboxProcessor<TestDb>(scope.ServiceProvider.GetRequiredService<TestDb>(), scope.ServiceProvider, registry, "catalog", _clock);
        return await processor.ProcessAsync(envelope, Ct);
    }

    [Fact]
    public async Task Event_is_handled_and_remembered_in_the_same_transaction()
    {
        var (services, newDb) = await SetUpAsync();

        var result = await ProcessAsync(services, Envelope("e-1", Registered("a@example.com")));

        result.ShouldBe(InboxResult.Handled);
        await using var db = newDb();
        (await db.Set<Note>().SingleAsync(Ct)).Text.ShouldBe("a@example.com");
        var inbox = await db.Set<InboxMessage>().SingleAsync(Ct);
        inbox.EventId.ShouldBe("e-1");
        inbox.Consumer.ShouldBe("catalog");
        inbox.EventType.ShouldBe("sensepath.identity.v1.UserRegistered");
        inbox.ProcessedAt.ShouldBe(_clock.GetUtcNow());
    }

    [Fact]
    public async Task Redelivered_event_is_handled_only_once()
    {
        var (services, newDb) = await SetUpAsync();
        var envelope = Envelope("e-1", Registered("a@example.com"));

        await ProcessAsync(services, envelope);
        var second = await ProcessAsync(services, envelope);

        second.ShouldBe(InboxResult.Duplicate);
        await using var db = newDb();
        (await db.Set<Note>().CountAsync(Ct)).ShouldBe(1);
    }

    [Fact]
    public async Task Failed_handler_leaves_nothing_behind_so_the_event_is_retried()
    {
        var fail = true;
        var (services, newDb) = await SetUpAsync((_, _) =>
        {
            if (fail)
            {
                throw new InvalidOperationException("downstream unavailable");
            }
        });
        var envelope = Envelope("e-1", Registered("a@example.com"));

        await Should.ThrowAsync<InvalidOperationException>(() => ProcessAsync(services, envelope));
        await using (var db = newDb())
        {
            (await db.Set<Note>().CountAsync(Ct)).ShouldBe(0);
            (await db.Set<InboxMessage>().CountAsync(Ct)).ShouldBe(0);
        }

        fail = false;
        (await ProcessAsync(services, envelope)).ShouldBe(InboxResult.Handled);
    }

    [Fact]
    public async Task Event_without_a_handler_is_skipped()
    {
        var (services, newDb) = await SetUpAsync();

        var result = await ProcessAsync(services, Envelope("e-1", new UserRolesChanged { UserId = "user-1" }));

        result.ShouldBe(InboxResult.Ignored);
        await using var db = newDb();
        (await db.Set<Note>().CountAsync(Ct)).ShouldBe(0);
    }

    [Fact]
    public async Task Handler_runs_inside_the_producer_trace_and_sees_the_event_metadata()
    {
        const string traceparent = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
        string? parent = null;
        EventContext? context = null;
        var (services, _) = await SetUpAsync((_, ctx) =>
        {
            parent = Activity.Current?.ParentId;
            context = ctx;
        });
        using var listener = new ActivityListener
        {
            ShouldListenTo = source => source.Name == InboxProcessor.ActivitySourceName,
            Sample = (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllDataAndRecorded,
        };
        ActivitySource.AddActivityListener(listener);

        await ProcessAsync(services, Envelope("e-1", Registered("a@example.com"), traceparent));

        parent.ShouldBe(traceparent);
        context.ShouldNotBeNull();
        context.EventId.ShouldBe("e-1");
        context.AggregateId.ShouldBe("user-1");
        context.OccurredAt.ShouldBe(new DateTimeOffset(2026, 12, 1, 8, 0, 0, TimeSpan.Zero));
    }
}

/// <summary>Test handler: writes a note through the same DbContext as the inbox.</summary>
public sealed class NoteWriter(TestDb db, NoteWriter.Callback callback) : IHandleEvent<UserRegistered>
{
    public sealed record Callback(Action<UserRegistered, EventContext> Invoke);

    public Task HandleAsync(UserRegistered @event, EventContext context, CancellationToken cancellationToken)
    {
        callback.Invoke(@event, context);
        db.Set<Note>().Add(new Note { Id = Guid.NewGuid(), Text = @event.Email });
        return Task.CompletedTask;
    }
}
