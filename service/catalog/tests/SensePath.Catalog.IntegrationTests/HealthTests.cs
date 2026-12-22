using System.Net;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Catalog.IntegrationTests;

public sealed class HealthTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Service_is_live_and_ready_once_the_database_is_migrated()
    {
        var client = factory.CreateClient();

        (await client.GetAsync("/health/live", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await client.GetAsync("/health/ready", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Readiness_waits_for_migrations_so_a_slow_database_never_kills_the_pod()
    {
        var state = new MigrationState();
        var check = new MigrationHealthCheck(state);

        (await check.CheckHealthAsync(new HealthCheckContext(), Ct)).Status.ShouldBe(HealthStatus.Unhealthy);
        state.MarkCompleted();
        (await check.CheckHealthAsync(new HealthCheckContext(), Ct)).Status.ShouldBe(HealthStatus.Healthy);
    }
}
