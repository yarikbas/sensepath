using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using OpenTelemetry;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;
using SensePath.Identity.Api.Endpoints;
using SensePath.Identity.Infrastructure;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Identity.Infrastructure.Tokens;
using SensePath.ServiceDefaults;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddRequestErrors();
builder.Services.AddOpenApi();
builder.Services.AddIdentityInfrastructure(builder.Configuration);

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer();
builder.Services
    .AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<SigningKeys, IOptions<JwtOptions>>((bearer, keys, jwt) =>
    {
        bearer.MapInboundClaims = false;
        bearer.TokenValidationParameters = new TokenValidationParameters
        {
            ValidIssuer = jwt.Value.Issuer,
            ValidAudience = jwt.Value.Audience,
            IssuerSigningKey = keys.SecurityKey,
            NameClaimType = "name",
            RoleClaimType = "role",
            ClockSkew = TimeSpan.FromSeconds(30),
        };
    });
builder.Services.AddAuthorization(Policies.Configure);

builder.Services.AddHealthChecks()
    .AddNpgSql(sp => builder.Configuration.GetConnectionString("IdentityDb")!, name: "postgres", tags: ["ready"]);

builder.Services.AddOpenTelemetry()
    .ConfigureResource(r => r.AddService("identity"))
    .WithTracing(t => t.AddAspNetCoreInstrumentation().AddHttpClientInstrumentation().AddNpgsql())
    .WithMetrics(m => m.AddAspNetCoreInstrumentation().AddHttpClientInstrumentation().AddNpgsqlInstrumentation())
    .WithLogging()
    .UseOtlpExporter();

builder.Services.ReadLinkKeysAfterMigrations();
var app = builder.Build();

var signingKeys = app.Services.GetRequiredService<SigningKeys>();
if (signingKeys.IsEphemeral && !app.Environment.IsDevelopment() && !app.Environment.IsEnvironment("Testing"))
{
    throw new InvalidOperationException("Jwt:SigningKeyPem must be configured outside Development.");
}

if (string.IsNullOrEmpty(app.Configuration[DataProtectionSetup.CertificateSetting]) && !app.Environment.IsDevelopment() && !app.Environment.IsEnvironment("Testing"))
{
    throw new InvalidOperationException($"{DataProtectionSetup.CertificateSetting} must be configured outside Development.");
}

app.UseExceptionHandler();
app.UseAuthentication();
app.UseAuthorization();

app.MapOpenApi();
app.MapGet("/.well-known/jwks.json", (SigningKeys keys) => Results.Ok(new { keys = new[] { keys.PublicJwk } }))
    .WithTags("Discovery");
app.MapAuthEndpoints();
app.MapUserEndpoints();
app.MapHealthChecks("/health/live", new() { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new() { Predicate = c => c.Tags.Contains("ready") });

await app.RunAsync();

public partial class Program;
