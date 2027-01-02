using SensePath.ServiceDefaults;
using SensePath.Support.Api;
using SensePath.Support.Api.Endpoints;
using SensePath.Support.Application;
using SensePath.Support.Infrastructure;
using SensePath.Support.Infrastructure.Persistence;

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
app.UseDeletedPeople<SupportDb>();
app.UseAuthorization();

app.MapOpenApi();
app.MapSupportEndpoints();
app.MapKnowledgeEndpoints();
app.MapAdminStats<ISupportStore>(async (store, since, ct) =>
{
    var stats = await store.StatsAsync(since, ct);
    return (stats.Counters, stats.Events);
});
app.MapHealthEndpoints();

await app.RunAsync();

public partial class Program;
