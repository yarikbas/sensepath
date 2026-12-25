using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using SensePath.Identity.Api.Endpoints;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Infrastructure.Users;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(SensePath.Identity.IntegrationTests.IdentityApiFactory))]

namespace SensePath.Identity.IntegrationTests;

/// <summary>Runs the real API against a PostgreSQL container.</summary>
public sealed class IdentityApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:17-alpine").Build();

    public MailboxFake Mailbox { get; } = new();

    public async ValueTask InitializeAsync()
    {
        await _postgres.StartAsync();
        await WaitUntilReadyAsync(); // migrations run in the background once the host starts
    }

    private async Task WaitUntilReadyAsync()
    {
        using var client = CreateClient();
        var deadline = DateTime.UtcNow.AddMinutes(1);
        while ((await client.GetAsync("/health/ready")).StatusCode != System.Net.HttpStatusCode.OK)
        {
            if (DateTime.UtcNow > deadline)
            {
                throw new TimeoutException("Identity did not become ready (database migrations) within a minute.");
            }

            await Task.Delay(100);
        }
    }

    /// <summary>An empty database of its own, for tests of the start.</summary>
    public async Task<string> CreateDatabaseAsync(CancellationToken cancellationToken)
    {
        var name = "identity_" + Guid.NewGuid().ToString("N");
        await using var source = NpgsqlDataSource.Create(_postgres.GetConnectionString());
        await using var database = source.CreateCommand($"CREATE DATABASE {name}");
        await database.ExecuteNonQueryAsync(cancellationToken);
        return new NpgsqlConnectionStringBuilder(_postgres.GetConnectionString()) { Database = name }.ConnectionString;
    }

    /// <summary>An empty database owned by the role "identity", as in the cluster; the tests' own role has another name.</summary>
    public async Task<string> CreateDatabaseLikeInTheClusterAsync(CancellationToken cancellationToken)
    {
        var name = "identity_" + Guid.NewGuid().ToString("N");
        await using var source = NpgsqlDataSource.Create(_postgres.GetConnectionString());
        await using (var role = source.CreateCommand("CREATE ROLE identity LOGIN PASSWORD 'identity'"))
        {
            await role.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var database = source.CreateCommand($"CREATE DATABASE {name} OWNER identity"))
        {
            await database.ExecuteNonQueryAsync(cancellationToken);
        }

        return new NpgsqlConnectionStringBuilder(_postgres.GetConnectionString()) { Username = "identity", Password = "identity", Database = name }.ConnectionString;
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        await _postgres.DisposeAsync();
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:IdentityDb", _postgres.GetConnectionString());
        builder.UseSetting("Outbox:Enabled", "false"); // tests read the outbox table; nothing is sent to Kafka
        builder.UseSetting("Inbox:Enabled", "false"); // tests feed events through InboxProcessor directly
        builder.ConfigureTestServices(services => services.AddSingleton<IEmailSender>(Mailbox));
    }

    /// <summary>Registers an account; nobody is signed in until the words of the letter are said.</summary>
    public async Task<HttpResponseMessage> RegisterOnlyAsync(HttpClient client, string email, string displayName = "Test User") =>
        await client.PostAsJsonAsync(
            "/auth/register",
            new RegisterRequest(email, displayName, "uk"),
            TestContext.Current.CancellationToken);

    /// <summary>The id a browser keeps from the answer to a registration or to a request for a code.</summary>
    public static async Task<Guid> CodeIdAsync(HttpResponseMessage sent)
    {
        sent.StatusCode.ShouldBe(System.Net.HttpStatusCode.Accepted);
        return (await sent.Content.ReadFromJsonAsync<CodeSentResponse>(TestContext.Current.CancellationToken))!.CodeId;
    }

    /// <summary>Asks for a letter and returns what a browser and a mailbox know after it.</summary>
    public async Task<(Guid Id, string Words)> AskForCodeAsync(HttpClient client, string email) =>
        (await CodeIdAsync(await client.PostAsJsonAsync("/auth/code", new SendCodeRequest(email), TestContext.Current.CancellationToken)), Mailbox.LastCode(email));

    /// <summary>Registers, sets a password with the words of the letter and returns the issued tokens.</summary>
    public async Task<TokenResponse> RegisterAsync(HttpClient client, string? email = null, string password = "Password123")
    {
        email ??= $"user-{Guid.NewGuid():N}@example.com";
        var codeId = await CodeIdAsync(await RegisterOnlyAsync(client, email));
        var confirmed = await client.PostAsJsonAsync(
            "/auth/set-password",
            new SetPasswordRequest(codeId, Mailbox.LastCode(email), password),
            TestContext.Current.CancellationToken);
        confirmed.EnsureSuccessStatusCode();
        return (await confirmed.Content.ReadFromJsonAsync<TokenResponse>(TestContext.Current.CancellationToken))!;
    }

    public async Task<HttpClient> CreateClientWithRoleAsync(string role)
    {
        var client = CreateClient();
        var email = $"{role}-{Guid.NewGuid():N}@example.com";
        await RegisterAsync(client, email);

        using (var scope = Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
            var user = (await users.FindByEmailAsync(email))!;
            await users.AddToRoleAsync(user, role);
        }

        var login = await client.PostAsJsonAsync(
            "/auth/login",
            new LoginRequest(email, "Password123"),
            TestContext.Current.CancellationToken);
        var tokens = (await login.Content.ReadFromJsonAsync<TokenResponse>(TestContext.Current.CancellationToken))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens.AccessToken);
        return client;
    }
}
