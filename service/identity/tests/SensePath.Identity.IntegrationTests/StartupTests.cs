using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using SensePath.Identity.Infrastructure.Persistence;

namespace SensePath.Identity.IntegrationTests;

public sealed class StartupTests(IdentityApiFactory factory)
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
    public async Task Service_stays_live_but_not_ready_while_the_database_is_unreachable()
    {
        // On a busy cluster PostgreSQL can start after identity. Kubernetes restarts a pod that is not
        // live, and a restart in the middle of a migration left half a schema behind; so the host must
        // answer liveness right away and only hold back readiness until migrations are applied.
        // Nothing listens on port 1, so every connection attempt fails at once.
        await using var offline = new SeparateDatabaseFactory("Host=127.0.0.1;Port=1;Database=identity;Username=x;Password=x;Timeout=1");
        var client = offline.CreateClient();

        (await client.GetAsync("/health/live", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await client.GetAsync("/health/ready", Ct)).StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
    }

    [Fact]
    public async Task Service_starts_again_on_a_database_it_has_already_migrated()
    {
        // In the cluster the role is called "identity", like the schema of the tables. PostgreSQL looks for a table
        // without a schema in the schema named like the role first, so the second start found no migration history there
        // and tried to create every table again.
        var database = await factory.CreateDatabaseLikeInTheClusterAsync(Ct);

        for (var start = 1; start <= 2; start++)
        {
            await using var service = new SeparateDatabaseFactory(database);
            var client = service.CreateClient();
            var deadline = DateTime.UtcNow.AddSeconds(20);
            while ((await client.GetAsync("/health/ready", Ct)).StatusCode != HttpStatusCode.OK)
            {
                DateTime.UtcNow.ShouldBeLessThan(deadline, $"start {start} did not become ready");
                await Task.Delay(100, Ct);
            }
        }
    }

    [Fact]
    public async Task Readiness_waits_for_migrations()
    {
        var state = new MigrationState();
        var check = new MigrationHealthCheck(state);

        (await check.CheckHealthAsync(new HealthCheckContext(), Ct)).Status.ShouldBe(HealthStatus.Unhealthy);
        state.MarkCompleted();
        (await check.CheckHealthAsync(new HealthCheckContext(), Ct)).Status.ShouldBe(HealthStatus.Healthy);
    }

    private sealed class SeparateDatabaseFactory(string connectionString) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:IdentityDb", connectionString);
            builder.UseSetting("Outbox:Enabled", "false");
        }
    }
}
