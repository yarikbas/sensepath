using System.Net;
using System.Net.Http.Json;
using SensePath.ServiceDefaults;

namespace SensePath.Billing.IntegrationTests;

[Collection("books")]
public sealed class AdminStatsTests(BillingApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Admin_sees_counters_and_thirty_days_of_revenueCents()
    {
        var user = factory.CreateClientFor();

        var response = await factory.CreateClientFor(null, "admin").GetAsync("/admin/stats", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var stats = (await response.Content.ReadFromJsonAsync<StatsResponse>(Ct))!;
        var counters = stats.Counters;
        counters.Keys.ShouldBe(["accounts", "paying", "onTrial", "revenueCents", "refundedCents", "creditsEarnedCents", "failedEvents"], ignoreOrder: true);
        stats.Daily["revenueCents"].Count.ShouldBe(AdminStatsExtensions.DefaultDays);
        stats.Daily["revenueCents"][^1].Day.ShouldBe(DateOnly.FromDateTime(DateTime.UtcNow));

    }

    [Fact]
    public async Task Only_admins_see_stats()
    {
        (await factory.CreateClientFor().GetAsync("/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await factory.CreateClient().GetAsync("/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }
}
