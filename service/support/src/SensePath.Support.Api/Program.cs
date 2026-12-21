using SensePath.ServiceDefaults;
using SensePath.Support.Api;
using SensePath.Support.Api.Endpoints;
using SensePath.Support.Infrastructure;

var builder = WebApplication.CreateBuilder(args);

builder.AddServiceDefaults("support", "Npgsql");
builder.Services.AddOpenApi();
builder.Services.AddExceptionHandler<SupportExceptionHandler>();
builder.Services.AddSupportInfrastructure(builder.Configuration);
builder.Services.AddIdentityJwt(builder.Configuration);
builder.Services.AddHealthChecks()
    .AddNpgSql(sp => builder.Configuration.GetConnectionString("SupportDb")!, name: "postgres", tags: [ServiceDefaultsExtensions.ReadyTag]);

var app = builder.Build();

app.UseExceptionHandler();
app.UseAuthentication();
app.UseAuthorization();

app.MapOpenApi();
app.MapSupportEndpoints();
app.MapStatsEndpoints();
app.MapHealthEndpoints();

await app.RunAsync();

public partial class Program;
