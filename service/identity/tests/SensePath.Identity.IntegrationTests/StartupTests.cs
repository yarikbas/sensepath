using System.Collections.Concurrent;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Logging;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Identity.IntegrationTests;

public sealed class StartupTests(IdentityApiFactory factory)
{
    /// <summary>Nothing listens on port 1, so every connection attempt fails at once.</summary>
    private const string Unreachable = "Host=127.0.0.1;Port=1;Database=identity;Username=x;Password=x;Timeout=1";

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
        await using var offline = new SeparateDatabaseFactory(Unreachable);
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
            await service.WaitUntilReadyAsync($"start {start}");
        }
    }

    [Fact]
    public async Task First_start_asks_for_no_table_before_it_exists()
    {
        await using var service = new SeparateDatabaseFactory(await factory.CreateDatabaseAsync(Ct), ("Outbox:Enabled", "true"));

        await service.WaitUntilReadyAsync("the first start");

        // Migrations themselves begin with one failed look at their own history table.
        service.Errors.Where(e => !e.Contains("__EFMigrationsHistory", StringComparison.Ordinal)).ShouldBeEmpty();
    }

    [Fact]
    public async Task Keys_of_the_links_in_letters_are_encrypted_in_the_database()
    {
        // Whoever reads the database (a copy of it, for example) could make a link that sets a new password.
        var database = await factory.CreateDatabaseAsync(Ct);
        var settings = NewCertificate();
        string link;
        await using (var service = new SeparateDatabaseFactory(database, settings))
        {
            await service.WaitUntilReadyAsync("the first start");
            link = service.Services.GetRequiredService<IDataProtectionProvider>().CreateProtector("link").Protect("user-1");
            await using var scope = service.Services.CreateAsyncScope();
            var key = (await scope.ServiceProvider.GetRequiredService<IdentityDb>().DataProtectionKeys.ToListAsync(Ct)).ShouldHaveSingleItem();
            key.Xml.ShouldNotBeNull().ShouldContain("EncryptedData");
            key.Xml.ShouldNotContain("masterKey");
        }

        await using (var restarted = new SeparateDatabaseFactory(database, settings))
        {
            await restarted.WaitUntilReadyAsync("the second start");
            restarted.Services.GetRequiredService<IDataProtectionProvider>().CreateProtector("link").Unprotect(link).ShouldBe("user-1", "a link from before the restart still works");
        }

        // A backup restored into a new cluster: the certificate is not in it, so old links are lost, but not the service.
        await using var restored = new SeparateDatabaseFactory(database, NewCertificate());
        await restored.WaitUntilReadyAsync("a restored copy");
        var links = restored.Services.GetRequiredService<IDataProtectionProvider>().CreateProtector("link");
        Should.Throw<CryptographicException>(() => links.Unprotect(link));
        links.Unprotect(links.Protect("user-2")).ShouldBe("user-2");
    }

    [Fact]
    public async Task Keys_stored_readable_by_an_older_version_are_replaced()
    {
        var database = await factory.CreateDatabaseAsync(Ct);
        await using (var older = new SeparateDatabaseFactory(database))
        {
            await older.WaitUntilReadyAsync("the older version");
            await using var scope = older.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<IdentityDb>();
            (await db.DataProtectionKeys.SingleAsync(Ct)).Xml.ShouldNotBeNull().ShouldContain("masterKey");
            await db.GetService<IMigrator>().MigrateAsync("BlockedAccounts", Ct);
        }

        await using var service = new SeparateDatabaseFactory(database, NewCertificate());
        await service.WaitUntilReadyAsync("the new version");

        await using var after = service.Services.CreateAsyncScope();
        var keys = await after.ServiceProvider.GetRequiredService<IdentityDb>().DataProtectionKeys.Select(k => k.Xml).ToListAsync(Ct);
        keys.ShouldHaveSingleItem().ShouldNotBeNull().ShouldNotContain("masterKey");
    }

    [Theory]
    [InlineData("Jwt:SigningKeyPem")]
    [InlineData("DataProtection:CertificatePem")]
    public async Task In_production_the_service_does_not_start_without_its_secrets(string missing)
    {
        using var rsa = RSA.Create(2048);
        (string Name, string Value)[] all = [("environment", "Production"), ("Jwt:SigningKeyPem", rsa.ExportPkcs8PrivateKeyPem()), .. NewCertificate()];
        await using var service = new SeparateDatabaseFactory(Unreachable, [.. all.Where(s => s.Name != missing)]);

        Should.Throw<InvalidOperationException>(service.CreateClient).Message.ShouldContain(missing);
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

    private static (string Name, string Value)[] NewCertificate()
    {
        using var rsa = RSA.Create(2048);
        using var certificate = new CertificateRequest("CN=identity-data-protection", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1)
            .CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1));
        return [("DataProtection:CertificatePem", certificate.ExportCertificatePem()), ("DataProtection:KeyPem", rsa.ExportRSAPrivateKeyPem())];
    }

    private sealed class SeparateDatabaseFactory(string connectionString, params (string Name, string Value)[] settings) : WebApplicationFactory<Program>, ILoggerProvider, ILogger
    {
        public ConcurrentQueue<string> Errors { get; } = new();

        public async Task WaitUntilReadyAsync(string what)
        {
            var client = CreateClient();
            var deadline = DateTime.UtcNow.AddSeconds(20);
            while ((await client.GetAsync("/health/ready", Ct)).StatusCode != HttpStatusCode.OK)
            {
                DateTime.UtcNow.ShouldBeLessThan(deadline, $"{what} did not become ready");
                await Task.Delay(100, Ct);
            }
        }

        public ILogger CreateLogger(string categoryName) => this;

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Error;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (IsEnabled(logLevel) && !formatter(state, exception).StartsWith("Health check", StringComparison.Ordinal))
            {
                Errors.Enqueue(formatter(state, exception));
            }
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:IdentityDb", connectionString);
            builder.UseSetting("Outbox:Enabled", "false");
            foreach (var (name, value) in settings)
            {
                builder.UseSetting(name, value);
            }

            builder.ConfigureLogging(l => l.AddProvider(this));
        }
    }
}
