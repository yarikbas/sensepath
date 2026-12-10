using SensePath.Billing.Api;
using SensePath.Billing.Api.Endpoints;
using SensePath.Billing.Api.Grpc;
using SensePath.Billing.Infrastructure;
using SensePath.ServiceDefaults;

var builder = WebApplication.CreateBuilder(args);

builder.AddServiceDefaults("billing", "Npgsql");
builder.Services.AddOpenApi();
builder.Services.AddExceptionHandler<BillingExceptionHandler>();
builder.Services.AddBillingInfrastructure(builder.Configuration);
builder.Services.AddIdentityJwt(builder.Configuration);
builder.Services.AddGrpc();
builder.Services.AddHealthChecks()
    .AddNpgSql(sp => builder.Configuration.GetConnectionString("BillingDb")!, name: "postgres", tags: [ServiceDefaultsExtensions.ReadyTag]);

var app = builder.Build();

app.UseExceptionHandler();
app.UseAuthentication();
app.UseAuthorization();

app.MapOpenApi();
app.MapBillingEndpoints();
app.MapGrpcService<EntitlementsGrpcService>();
app.MapStatsEndpoints();
app.MapHealthEndpoints();

await app.RunAsync();

public partial class Program;
