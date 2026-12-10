using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace SensePath.Gateway;

internal static class GatewaySetup
{
    public const string CorsPolicy = "web";
    public const string AuthRateLimitPolicy = "auth";
    public const string AuthenticatedPolicy = "authenticated";
    public const string AdminPolicy = "admin";

    public static void AddGatewayAuthentication(this IServiceCollection services, IConfiguration configuration)
    {
        var jwt = configuration.GetSection("Jwt");
        var jwksUrl = jwt["JwksUrl"] ?? throw new InvalidOperationException("Jwt:JwksUrl is required.");

        var documents = new HttpDocumentRetriever { RequireHttps = jwksUrl.StartsWith("https", StringComparison.OrdinalIgnoreCase) };
        var keys = new ConfigurationManager<OpenIdConnectConfiguration>(jwksUrl, new JwksConfigurationRetriever(), documents)
        {
            AutomaticRefreshInterval = TimeSpan.FromMinutes(10),
            RefreshInterval = TimeSpan.FromSeconds(1),
        };
        services.AddSingleton(new FreshSigningKeys(jwksUrl, documents, TimeProvider.System, TimeSpan.FromSeconds(1)));

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(options =>
        {
            options.MapInboundClaims = false;
            options.ConfigurationManager = keys;
            options.Events = new JwtBearerEvents { OnAuthenticationFailed = KeyRotation.RetryWithFreshKeysAsync };
            options.TokenValidationParameters = new TokenValidationParameters
            {
                ValidIssuer = jwt["Issuer"] ?? "sensepath-identity",
                ValidAudience = jwt["Audience"] ?? "sensepath",
                NameClaimType = "name",
                RoleClaimType = "role",
                ClockSkew = TimeSpan.FromSeconds(30),
            };
        });

        services.AddAuthorizationBuilder()
            .AddPolicy(AuthenticatedPolicy, p => p.RequireAuthenticatedUser())
            .AddPolicy(AdminPolicy, p => p.RequireRole("admin"));
    }

    public static void AddGatewayRateLimiting(this IServiceCollection services, IConfiguration configuration)
    {
        var auth = configuration.GetSection("RateLimiting:Auth");
        var permitLimit = auth.GetValue("PermitLimit", 10);
        var window = auth.GetValue("Window", TimeSpan.FromMinutes(1));

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            // Brute-force protection for login/registration: per client IP.
            options.AddPolicy(AuthRateLimitPolicy, context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    _ => new FixedWindowRateLimiterOptions { PermitLimit = permitLimit, Window = window, QueueLimit = 0 }));
        });
    }

    public static void AddGatewayCors(this IServiceCollection services, IConfiguration configuration)
    {
        var origins = configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        services.AddCors(options => options.AddPolicy(CorsPolicy, policy => policy
            .WithOrigins(origins)
            .AllowAnyHeader()
            .AllowAnyMethod()
            .WithExposedHeaders("Retry-After")));
    }

    /// <summary>
    /// The web pod's nginx forwards browser calls to the gateway. Trust its X-Forwarded-For only when the
    /// direct caller is inside <c>ForwardedHeaders:KnownNetworks</c> (the cluster's pod network), so rate
    /// limits apply to the real client and outsiders cannot fake their address.
    /// </summary>
    public static void AddGatewayForwardedHeaders(this IServiceCollection services, IConfiguration configuration)
    {
        var networks = configuration.GetSection("ForwardedHeaders:KnownNetworks").Get<string[]>() ?? [];
        services.Configure<ForwardedHeadersOptions>(options =>
        {
            options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            foreach (var network in networks)
            {
                options.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(network));
            }
        });
    }
}
