using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace SensePath.Gateway.Tests;

/// <summary>Runs the gateway in memory, proxying to a real <see cref="FakeIdentityService"/>.</summary>
public sealed class GatewayFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public FakeIdentityService Identity { get; } = new();

    public int AuthPermitLimit { get; init; } = 1000;

    public async ValueTask InitializeAsync() => await Identity.StartAsync();

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        await Identity.DisposeAsync();
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ReverseProxy:Clusters:identity:Destinations:primary:Address", Identity.BaseAddress);
        builder.UseSetting("Jwt:JwksUrl", $"{Identity.BaseAddress.TrimEnd('/')}/.well-known/jwks.json");
        builder.UseSetting("RateLimiting:Auth:PermitLimit", AuthPermitLimit.ToString(System.Globalization.CultureInfo.InvariantCulture));
        builder.UseSetting("Cors:AllowedOrigins:0", "https://app.sensepath.test");
    }
}
