using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using SensePath.Devices.Api;
using SensePath.Devices.Api.Endpoints;
using SensePath.Devices.Application;
using SensePath.Devices.Infrastructure;
using SensePath.Devices.Infrastructure.Persistence;
using SensePath.ServiceDefaults;

var builder = WebApplication.CreateBuilder(args);

builder.AddServiceDefaults("devices", "Npgsql");
builder.Services.AddOpenApi();
builder.Services.AddExceptionHandler<DevicesExceptionHandler>();
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(System.Text.Json.JsonNamingPolicy.CamelCase, allowIntegerValues: false)));
builder.Services.AddDevicesInfrastructure(builder.Configuration);
builder.Services.AddScoped<DeviceAuthFilter>();
builder.Services.AddIdentityJwt(builder.Configuration);
// Nobody may fill the list of visible devices: they are limited per client address. Only the gateway can reach this service, and it reports the client in X-Forwarded-For (ForwardedHeaders_Enabled in appsettings.json).
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy(DevicesEndpoints.PairingRateLimit, http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = builder.Configuration.GetValue("Pairing:AttemptsPerMinute", 10), Window = TimeSpan.FromMinutes(1) }));
});
builder.Services.AddHealthChecks()
    .AddNpgSql(sp => builder.Configuration.GetConnectionString("DevicesDb")!, name: "postgres", tags: [ServiceDefaultsExtensions.ReadyTag]);

var app = builder.Build();

app.UseExceptionHandler();
app.UseAuthentication();
app.UseDeletedPeople<DevicesDb>();
app.UseAuthorization();
app.UseRateLimiter();

app.MapOpenApi();
app.MapDevicesEndpoints();
app.MapAdminStats<IDevicesStore>(async (store, since, ct) =>
{
    var stats = await store.StatsAsync(since, ct);
    return (stats.Counters, stats.Events);
});
app.MapHealthEndpoints();

await app.RunAsync();

public partial class Program;
