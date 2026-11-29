using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Identity.Api.Endpoints;
using SensePath.Identity.Infrastructure.Users;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(SensePath.Identity.IntegrationTests.IdentityApiFactory))]

namespace SensePath.Identity.IntegrationTests;

/// <summary>Runs the real API against a PostgreSQL container.</summary>
public sealed class IdentityApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:17-alpine").Build();

    public async ValueTask InitializeAsync()
    {
        await _postgres.StartAsync();
        _ = Server; // start the host so migrations run once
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
    }

    public async Task<TokenResponse> RegisterAsync(HttpClient client, string? email = null, string password = "Password123")
    {
        email ??= $"user-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync(
            "/auth/register",
            new RegisterRequest(email, password, "Test User", "uk"),
            TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<TokenResponse>(TestContext.Current.CancellationToken))!;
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
