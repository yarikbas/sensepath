using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using OpenTelemetry;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

namespace SensePath.ServiceDefaults;

/// <summary>What every SensePath HTTP service needs: telemetry, health endpoints, clear refusals of bad requests.</summary>
public static class ServiceDefaultsExtensions
{
    public const string ReadyTag = "ready";

    /// <param name="serviceName">Service name in traces, e.g. <c>catalog</c>.</param>
    /// <param name="activitySources">Extra trace sources, e.g. <c>Npgsql</c> or the messaging source.</param>
    public static IHostApplicationBuilder AddServiceDefaults(this IHostApplicationBuilder builder, string serviceName, params string[] activitySources)
    {
        ArgumentNullException.ThrowIfNull(builder);
        builder.Services.AddRequestErrors();
        builder.Services.AddHealthChecks();
        builder.Services.AddOpenTelemetry()
            .ConfigureResource(r => r.AddService(serviceName))
            .WithTracing(t => t.AddAspNetCoreInstrumentation().AddHttpClientInstrumentation().AddSource(activitySources))
            .WithMetrics(m => m.AddAspNetCoreInstrumentation().AddHttpClientInstrumentation())
            .WithLogging()
            .UseOtlpExporter();
        return builder;
    }

    /// <summary>
    /// Problem details, and a clear 400 or 409 instead of a 500 when the request itself is the problem.
    /// The service still calls <c>UseExceptionHandler</c>.
    /// </summary>
    public static IServiceCollection AddRequestErrors(this IServiceCollection services)
    {
        services.AddProblemDetails();
        services.AddExceptionHandler<BadRequestHandler>();
        services.AddExceptionHandler<DataErrorHandler>();
        // By default only a developer's computer throws; elsewhere the caller gets an empty 400. One way everywhere.
        services.Configure<RouteHandlerOptions>(o => o.ThrowOnBadRequest = true);
        services.ConfigureHttpJsonOptions(o =>
        {
            // A missing or null field is refused before our code runs. Optional fields are nullable with a default.
            o.SerializerOptions.RespectNullableAnnotations = true;
            o.SerializerOptions.RespectRequiredConstructorParameters = true;
        });
        return services;
    }

    /// <summary><c>/health/live</c> (process is up) and <c>/health/ready</c> (checks tagged <see cref="ReadyTag"/>).</summary>
    public static WebApplication MapHealthEndpoints(this WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);
        app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false });
        app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = c => c.Tags.Contains(ReadyTag) });
        return app;
    }

    /// <summary>
    /// Validates access tokens issued by the identity service, with keys from its JWKS
    /// (<c>Jwt:JwksUrl</c>, <c>Jwt:Issuer</c>, <c>Jwt:Audience</c>). The gateway checks tokens too;
    /// checking again here means a service is never open to a caller who bypasses the gateway.
    /// </summary>
    public static IServiceCollection AddIdentityJwt(this IServiceCollection services, IConfiguration configuration)
    {
        var jwt = configuration.GetSection("Jwt");
        services.TryAddSingleton<IDocumentRetriever>(_ =>
        {
            var url = jwt["JwksUrl"] ?? throw new InvalidOperationException("Jwt:JwksUrl is required.");
            return new HttpDocumentRetriever { RequireHttps = url.StartsWith("https", StringComparison.OrdinalIgnoreCase) };
        });

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
        services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
            .Configure<IDocumentRetriever>((options, documents) =>
            {
                var url = jwt["JwksUrl"] ?? throw new InvalidOperationException("Jwt:JwksUrl is required.");
                options.MapInboundClaims = false;
                options.ConfigurationManager = new ConfigurationManager<OpenIdConnectConfiguration>(url, new JwksConfigurationRetriever(), documents)
                {
                    AutomaticRefreshInterval = TimeSpan.FromMinutes(10),
                    RefreshInterval = TimeSpan.FromSeconds(1),
                };
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidIssuer = jwt["Issuer"] ?? "sensepath-identity",
                    ValidAudience = jwt["Audience"] ?? "sensepath",
                    NameClaimType = "name",
                    RoleClaimType = "role",
                    ClockSkew = TimeSpan.FromSeconds(30),
                };
            });
        services.AddAuthorization();
        return services;
    }

    /// <summary>The caller's user id (<c>sub</c> claim of the access token).</summary>
    public static Guid UserId(this ClaimsPrincipal user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return Guid.TryParse(user.FindFirstValue("sub"), out var id)
            ? id
            : throw new InvalidOperationException("The access token has no valid 'sub' claim.");
    }
}
