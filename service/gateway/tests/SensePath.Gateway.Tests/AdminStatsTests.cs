using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace SensePath.Gateway.Tests;

public class AdminStatsTests(GatewayFactory factory) : IClassFixture<GatewayFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private HttpClient ClientWith(params string[] roles)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", factory.Identity.IssueToken(roles));
        return client;
    }

    [Fact]
    public async Task Admin_gets_every_service_s_stats_in_one_answer_and_unreachable_ones_are_named()
    {
        var client = ClientWith("admin");

        var response = await client.GetAsync("/api/admin/stats", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        var services = doc.RootElement.GetProperty("services");
        // identity, devices, training, billing and support point at the fake, which echoes the path it was asked for.
        foreach (var name in new[] { "identity", "devices", "training", "billing", "support" })
        {
            services.GetProperty(name).GetProperty("path").GetString().ShouldBe("/admin/stats");
        }

        // catalog keeps its in-cluster address, which does not resolve in tests.
        services.GetProperty("catalog").ValueKind.ShouldBe(JsonValueKind.Null);
        var unavailable = doc.RootElement.GetProperty("unavailable").EnumerateArray().Select(e => e.GetString()).ToList();
        unavailable.ShouldBe(["catalog"], ignoreOrder: true);
        factory.Identity.Requests.ShouldContain(r => r.Path == "/admin/stats" && r.Authorization!.StartsWith("Bearer ", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Every_service_is_asked_for_the_period_the_admin_chose_and_for_nothing_else()
    {
        var stats = await ClientWith("admin").GetFromJsonAsync<JsonElement>("/api/admin/stats?from=2026-12-01&to=2026-12-03&secret=1", Ct);

        foreach (var name in new[] { "identity", "devices", "training", "billing", "support" })
        {
            stats.GetProperty("services").GetProperty(name).GetProperty("query").GetString().ShouldBe("?from=2026-12-01&to=2026-12-03");
        }
    }

    [Fact]
    public async Task A_period_the_services_refuse_is_the_admin_s_mistake_and_not_an_outage() =>
        (await ClientWith("admin").GetAsync("/api/admin/stats?from=tomorrow", Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

    [Fact]
    public async Task Only_admins_get_stats()
    {
        (await ClientWith("support").GetAsync("/api/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await factory.CreateClient().GetAsync("/api/admin/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }
}
