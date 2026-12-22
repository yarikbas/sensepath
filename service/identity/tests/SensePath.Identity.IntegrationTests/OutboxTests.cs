using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Identity.IntegrationTests;

public class OutboxTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Registration_stores_UserRegistered_in_the_outbox()
    {
        var email = $"outbox-{Guid.NewGuid():N}@example.com";

        (await factory.RegisterOnlyAsync(factory.CreateClient(), email)).EnsureSuccessStatusCode();

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityDb>();
        var events = await db.Set<OutboxMessage>().Where(m => m.Topic == "identity.user-events").ToListAsync(Ct);
        var registered = events
            .Select(m => EventEnvelope.Parser.ParseFrom(m.Payload))
            .Where(e => e.EventType == UserRegistered.Descriptor.FullName)
            .Select(e => e.Payload.Unpack<UserRegistered>())
            .Where(r => r.Email == email)
            .ShouldHaveSingleItem();
        registered.PreferredLanguage.ShouldBe("uk");
        events.Single(m => m.Key == registered.UserId).PublishedAt.ShouldBeNull();
    }

    [Fact]
    public async Task Registering_a_taken_address_stores_no_event()
    {
        var email = $"outbox-dup-{Guid.NewGuid():N}@example.com";
        var client = factory.CreateClient();
        (await factory.RegisterOnlyAsync(client, email)).EnsureSuccessStatusCode();

        (await factory.RegisterOnlyAsync(client, email)).EnsureSuccessStatusCode();

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityDb>();
        var count = (await db.Set<OutboxMessage>().ToListAsync(Ct))
            .Select(m => EventEnvelope.Parser.ParseFrom(m.Payload).Payload)
            .Count(p => p.TryUnpack<UserRegistered>(out var registered) && registered.Email == email);
        count.ShouldBe(1);
    }
}
