using System.Net;
using System.Net.Http.Json;
using SensePath.Catalog.Api.Endpoints;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.IntegrationTests;

public sealed class AdminStatsTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Admin_sees_counters_and_thirty_days_of_uploads()
    {
        var user = factory.CreateClientFor();
        await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Stats", null, []), Ct);

        var response = await factory.CreateClientFor(null, "admin").GetAsync("/admin/stats", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var stats = (await response.Content.ReadFromJsonAsync<StatsResponse>(Ct))!;
        var counters = stats.Counters;
        counters.Keys.ShouldBe(["datasets", "readyDatasets", "images", "annotations", "classes", "failedEvents"], ignoreOrder: true);
        stats.Daily["uploads"].Count.ShouldBe(AdminStatsExtensions.DefaultDays);
        stats.Daily["uploads"][^1].Day.ShouldBe(DateOnly.FromDateTime(DateTime.UtcNow));
        counters["datasets"].ShouldBeGreaterThanOrEqualTo(1);
    }

    [Fact]
    public async Task Only_admins_see_stats()
    {
        (await factory.CreateClientFor().GetAsync("/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await factory.CreateClient().GetAsync("/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }
}
