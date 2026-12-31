using System.Net;
using System.Net.Http.Json;
using SensePath.ServiceDefaults;

namespace SensePath.Identity.IntegrationTests;

public class AdminStatsTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Admin_sees_user_counts_and_registrations_per_day()
    {
        await factory.RegisterAsync(factory.CreateClient(), $"stats-{Guid.NewGuid():N}@example.com");
        var admin = await factory.CreateClientWithRoleAsync("admin");

        var stats = await admin.GetFromJsonAsync<StatsResponse>("/admin/stats", Ct);

        stats!.Counters["users"].ShouldBeGreaterThanOrEqualTo(2);
        stats.Counters["admins"].ShouldBeGreaterThanOrEqualTo(1);
        stats.Counters.ShouldContainKey("confirmed");
        stats.Counters["failedEvents"].ShouldBe(0);
        var registrations = stats.Daily["registrations"];
        registrations.Count.ShouldBe(AdminStatsExtensions.DefaultDays);
        registrations[^1].Day.ShouldBe(DateOnly.FromDateTime(DateTime.UtcNow));
        registrations[^1].Value.ShouldBeGreaterThanOrEqualTo(2);
    }

    [Fact]
    public async Task Others_cannot_see_stats()
    {
        var support = await factory.CreateClientWithRoleAsync("support");

        (await support.GetAsync("/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }
}
