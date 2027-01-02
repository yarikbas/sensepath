using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace SensePath.Gateway.Tests;

/// <summary>Runs the gateway in memory, proxying to a real <see cref="FakeIdentityService"/>.</summary>
public sealed class GatewayFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public FakeIdentityService Identity { get; } = new();

    public int AuthPermitLimit { get; init; } = 1000;

    public int GeneralPermitLimit { get; init; } = 100_000;

    /// <summary>Address the in-memory server reports for every request (as if it came from the web pod).</summary>
    public IPAddress CallerAddress { get; init; } = IPAddress.Parse("10.244.0.7");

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
        // The fake also stands in for other services, to check which of their routes need a user token.
        builder.UseSetting("ReverseProxy:Clusters:devices:Destinations:primary:Address", Identity.BaseAddress);
        builder.UseSetting("ReverseProxy:Clusters:training:Destinations:primary:Address", Identity.BaseAddress);
        builder.UseSetting("ReverseProxy:Clusters:billing:Destinations:primary:Address", Identity.BaseAddress);
        builder.UseSetting("ReverseProxy:Clusters:support:Destinations:primary:Address", Identity.BaseAddress);
        builder.UseSetting("ReverseProxy:Clusters:speech:Destinations:primary:Address", Identity.BaseAddress);
        builder.UseSetting("Jwt:JwksUrl", $"{Identity.BaseAddress.TrimEnd('/')}/.well-known/jwks.json");
        builder.UseSetting("RateLimiting:Auth:PermitLimit", AuthPermitLimit.ToString(System.Globalization.CultureInfo.InvariantCulture));
        builder.UseSetting("RateLimiting:General:PermitLimit", GeneralPermitLimit.ToString(System.Globalization.CultureInfo.InvariantCulture));
        builder.UseSetting("Cors:AllowedOrigins:0", "https://app.sensepath.test");
        builder.UseSetting("ForwardedHeaders:KnownNetworks:0", "10.244.0.0/16");
        builder.ConfigureServices(services => services.AddSingleton<IStartupFilter>(new CallerAddressFilter(CallerAddress)));
    }

    private sealed class CallerAddressFilter(IPAddress address) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use((context, nextMiddleware) =>
            {
                context.Connection.RemoteIpAddress = address;
                return nextMiddleware(context);
            });
            next(app);
        };
    }
}
