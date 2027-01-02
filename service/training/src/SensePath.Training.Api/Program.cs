using SensePath.ServiceDefaults;
using SensePath.Training.Api;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Application;
using SensePath.Training.Infrastructure;
using SensePath.Training.Infrastructure.Persistence;

var builder = WebApplication.CreateBuilder(args);

builder.AddServiceDefaults("training", "Npgsql");
builder.Services.AddOpenApi();
builder.Services.AddExceptionHandler<TrainingExceptionHandler>();
builder.Services.AddTrainingInfrastructure(builder.Configuration);
builder.Services.AddIdentityJwt(builder.Configuration);
builder.Services.AddHealthChecks()
    .AddNpgSql(sp => builder.Configuration.GetConnectionString("TrainingDb")!, name: "postgres", tags: [ServiceDefaultsExtensions.ReadyTag]);

var app = builder.Build();

app.UseExceptionHandler();
app.UseAuthentication();
app.UseDeletedPeople<TrainingDb>();
app.UseAuthorization();

app.MapOpenApi();
app.MapTrainingEndpoints();
app.MapComputerEndpoints();
app.MapAdminJournal<TrainingDb>();
app.MapAdminStats<ITrainingStore>(async (store, since, ct) =>
{
    var stats = await store.StatsAsync(since, ct);
    return (stats.Counters, stats.Events);
});
app.MapHealthEndpoints();

await app.RunAsync();

public partial class Program;
