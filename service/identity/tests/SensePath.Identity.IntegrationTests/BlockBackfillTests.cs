using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Identity.IntegrationTests;

public class BlockBackfillTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task It_re_emits_UserBlocked_for_an_account_blocked_before_the_feature()
    {
        var email = $"backfill-{Guid.NewGuid():N}@example.com";
        (await factory.RegisterOnlyAsync(factory.CreateClient(), email)).EnsureSuccessStatusCode();

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityDb>();

        // Block the account directly, as if it had been blocked before devices and training began enforcing it:
        // no UserBlocked event was emitted, so those services never learned of it.
        var blockedAt = DateTimeOffset.UtcNow.AddHours(-3);
        var userId = await db.Users.Where(u => u.Email == email).Select(u => u.Id).SingleAsync(Ct);
        await db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(u => u.SetProperty(x => x.BlockedAt, blockedAt), Ct);

        (await scope.ServiceProvider.GetRequiredService<BlockBackfill>().RunAsync(Ct)).ShouldBeGreaterThanOrEqualTo(1);

        var blocked = (await db.Set<OutboxMessage>().Where(m => m.Topic == "identity.user-events" && m.Key == userId.ToString()).ToListAsync(Ct))
            .Select(m => EventEnvelope.Parser.ParseFrom(m.Payload).Payload)
            .Where(p => p.TryUnpack<UserBlocked>(out _))
            .Select(p => p.Unpack<UserBlocked>())
            .ShouldHaveSingleItem();
        blocked.BlockedAt.ToDateTimeOffset().ShouldBe(blockedAt, TimeSpan.FromSeconds(1));
    }
}
