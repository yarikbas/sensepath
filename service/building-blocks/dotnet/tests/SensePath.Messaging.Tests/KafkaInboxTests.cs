using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using SensePath.Contracts.Identity.V1;

namespace SensePath.Messaging.Tests;

public sealed class KafkaInboxTests(Containers containers)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Consumer_handles_each_event_once_retries_a_failed_one_and_passes_over_garbage()
    {
        var topic = $"test-{Guid.NewGuid():N}";
        var newDb = await containers.NewDatabaseAsync();
        var failuresLeft = 1;
        var builder = Host.CreateEmptyApplicationBuilder(new HostApplicationBuilderSettings());
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Kafka:BootstrapServers"] = containers.Kafka.GetBootstrapAddress(),
            ["Inbox:Consumer"] = "catalog",
            ["Inbox:Topics:0"] = topic,
            ["Inbox:RetryDelay"] = "00:00:00.200",
        });
        builder.Services.AddScoped(_ => newDb());
        builder.Services.AddSingleton(new NoteWriter.Callback((e, _) =>
        {
            if (e.Email == "b@example.com" && Interlocked.Decrement(ref failuresLeft) >= 0)
            {
                throw new InvalidOperationException("downstream unavailable");
            }
        }));
        builder.Services.AddEventInbox<TestDb>(builder.Configuration).Handle<UserRegistered, NoteWriter>();
        using var host = builder.Build();

        using var publisher = new KafkaMessagePublisher(Options.Create(new KafkaOptions { BootstrapServers = containers.Kafka.GetBootstrapAddress() }));
        async Task Publish(string eventId, string email) => await publisher.PublishAsync(
            new OutgoingMessage(topic, "user-1", InboxTests.Envelope(eventId, new UserRegistered { UserId = "user-1", Email = email }), new Dictionary<string, string>()),
            Ct);
        await publisher.PublishAsync(new OutgoingMessage(topic, "user-1", null!, new Dictionary<string, string>()), Ct); // nothing in it
        await publisher.PublishAsync(new OutgoingMessage(topic, "user-1", [255, 255], new Dictionary<string, string>()), Ct); // not an event
        await Publish("e-1", "a@example.com");
        await Publish("e-1", "a@example.com"); // redelivery after a relay crash
        await Publish("e-2", "b@example.com"); // fails once, then succeeds

        await host.StartAsync(Ct);
        var notes = await WaitForNotesAsync(newDb, count: 2);
        await Task.Delay(TimeSpan.FromSeconds(1), Ct);
        await host.StopAsync(Ct);

        notes.ShouldBe(["a@example.com", "b@example.com"], ignoreOrder: true);
        await using var db = newDb();
        (await db.Set<Note>().CountAsync(Ct)).ShouldBe(2);
        (await db.Set<DeadLetter>().CountAsync(Ct)).ShouldBe(1);
        failuresLeft.ShouldBeLessThan(0);
    }

    [Fact]
    public async Task Topic_that_appears_after_the_consumer_has_started_is_read_soon()
    {
        var (existing, later) = ($"test-{Guid.NewGuid():N}", $"test-{Guid.NewGuid():N}");
        var newDb = await containers.NewDatabaseAsync();
        var builder = Host.CreateEmptyApplicationBuilder(new HostApplicationBuilderSettings());
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Kafka:BootstrapServers"] = containers.Kafka.GetBootstrapAddress(),
            ["Inbox:Consumer"] = $"late-{Guid.NewGuid():N}",
            ["Inbox:Topics:0"] = existing,
            ["Inbox:Topics:1"] = later,
        });
        builder.Services.AddScoped(_ => newDb());
        builder.Services.AddSingleton(new NoteWriter.Callback((_, _) => { }));
        builder.Services.AddEventInbox<TestDb>(builder.Configuration).Handle<UserRegistered, NoteWriter>();
        using var host = builder.Build();
        using var publisher = new KafkaMessagePublisher(Options.Create(new KafkaOptions { BootstrapServers = containers.Kafka.GetBootstrapAddress() }));
        async Task Publish(string topic, string email) => await publisher.PublishAsync(
            new OutgoingMessage(topic, "user-1", InboxTests.Envelope(email, new UserRegistered { UserId = "user-1", Email = email }), new Dictionary<string, string>()),
            Ct);

        await Publish(existing, "first@example.com");
        await host.StartAsync(Ct);
        await WaitForNotesAsync(newDb, count: 1);
        await Publish(later, "second@example.com"); // the broker creates the topic with its first message
        var notes = await WaitForNotesAsync(newDb, count: 2);
        await host.StopAsync(Ct);

        notes.ShouldBe(["first@example.com", "second@example.com"], ignoreOrder: true);
    }

    private static async Task<List<string>> WaitForNotesAsync(Func<TestDb> newDb, int count)
    {
        var deadline = DateTime.UtcNow.AddSeconds(60);
        while (true)
        {
            await using var db = newDb();
            var notes = await db.Set<Note>().Select(n => n.Text).ToListAsync(Ct);
            if (notes.Count >= count || DateTime.UtcNow > deadline)
            {
                return notes;
            }

            await Task.Delay(200, Ct);
        }
    }
}
