using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace SensePath.Messaging.Tests;

public sealed class OutboxStartTests(Containers containers)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Relay_starts_when_the_migrations_are_done()
    {
        var newDb = await containers.NewDatabaseAsync();
        await using (var db = newDb())
        {
            new EventOutbox(db, TimeProvider.System).Add("t", "user-1", new Contracts.Identity.V1.UserRegistered { UserId = "user-1" });
            await db.SaveChangesAsync(Ct);
        }

        var asked = 0;
        var publisher = new RecordingPublisher();
        var builder = Host.CreateEmptyApplicationBuilder(new HostApplicationBuilderSettings());
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["Outbox:PollInterval"] = "00:00:00.050" });
        builder.Services.AddSingleton<IMessagePublisher>(publisher);
        builder.Services.AddSingleton<MigrationState>();
        builder.Services.AddScoped(_ =>
        {
            Interlocked.Increment(ref asked);
            return newDb();
        });
        builder.Services.AddEventOutbox<TestDb>(builder.Configuration);
        using var host = builder.Build();

        await host.StartAsync(Ct);
        await Task.Delay(300, Ct);
        asked.ShouldBe(0);

        host.Services.GetRequiredService<MigrationState>().MarkCompleted();
        for (var i = 0; i < 100 && publisher.Published.IsEmpty; i++)
        {
            await Task.Delay(50, Ct);
        }

        await host.StopAsync(Ct);
        publisher.Published.ShouldHaveSingleItem().Key.ShouldBe("user-1");
    }
}
