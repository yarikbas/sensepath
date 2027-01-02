using System.Threading.RateLimiting;
using SensePath.Billing.Api;
using SensePath.Billing.Api.Endpoints;
using SensePath.Billing.Api.Grpc;
using SensePath.Billing.Application;
using SensePath.Billing.Infrastructure;
using SensePath.Billing.Infrastructure.Persistence;
using SensePath.ServiceDefaults;

var builder = WebApplication.CreateBuilder(args);

builder.AddServiceDefaults("billing", "Npgsql");
builder.Services.AddOpenApi();
builder.Services.AddExceptionHandler<BillingExceptionHandler>();
builder.Services.AddBillingInfrastructure(builder.Configuration);
builder.Services.AddIdentityJwt(builder.Configuration);
builder.Services.AddGrpc();
// Paying for someone else tells whether an address has an account, and every checkout opens a page at the provider:
// limit how many one person can start.
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy(BillingEndpoints.CheckoutRateLimit, http => RateLimitPartition.GetFixedWindowLimiter(
        http.User.ToCaller().UserId,
        _ => new FixedWindowRateLimiterOptions { PermitLimit = builder.Configuration.GetValue("Checkout:AttemptsPerHour", 20), Window = TimeSpan.FromHours(1) }));
});
builder.Services.AddHealthChecks()
    .AddNpgSql(sp => builder.Configuration.GetConnectionString("BillingDb")!, name: "postgres", tags: [ServiceDefaultsExtensions.ReadyTag]);

var app = builder.Build();

app.UseExceptionHandler();
app.UseAuthentication();
app.UseDeletedPeople<BillingDb>();
app.UseAuthorization();
app.UseRateLimiter();

app.MapOpenApi();
app.MapBillingEndpoints();
app.MapGrpcService<EntitlementsGrpcService>();
app.MapAdminJournal<BillingDb>();
app.MapAdminStats<IBillingStore>(async (store, since, ct) =>
{
    var stats = await store.StatsAsync(since, ct);
    return (stats.Counters, stats.Events);
});
app.MapHealthEndpoints();

await app.RunAsync();

public partial class Program;
