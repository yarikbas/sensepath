using System.Net;
using System.Net.Http.Json;
using SensePath.ServiceDefaults;
using SensePath.Support.Api.Endpoints;

namespace SensePath.Support.IntegrationTests;

public sealed class AdminStatsTests(SupportApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Admin_sees_counters_and_thirty_days_of_tickets()
    {
        var user = factory.CreateClientFor();
        await user.PostAsJsonAsync("/tickets", new OpenTicketRequest("Stats", "Hello"), Ct);

        var response = await factory.CreateClientFor(null, "admin").GetAsync("/admin/stats", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var stats = (await response.Content.ReadFromJsonAsync<StatsResponse>(Ct))!;
        var counters = stats.Counters;
        counters.Keys.ShouldBe(["tickets", "open", "answered", "closed", "waitingForAdmin", "helped", "notHelped", "failedEvents"], ignoreOrder: true);
        stats.Daily["tickets"].Count.ShouldBe(AdminStatsExtensions.DefaultDays);
        stats.Daily["tickets"][^1].Day.ShouldBe(DateOnly.FromDateTime(DateTime.UtcNow));
        stats.Daily["tickets"][^1].Value.ShouldBeGreaterThanOrEqualTo(1);
    }

    [Fact]
    public async Task Only_admins_see_stats()
    {
        (await factory.CreateClientFor().GetAsync("/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await factory.CreateClient().GetAsync("/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }
}
