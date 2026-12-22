using SensePath.ServiceDefaults;
using SensePath.Training.Api;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Infrastructure;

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
app.UseAuthorization();

app.MapOpenApi();
app.MapTrainingEndpoints();
app.MapComputerEndpoints();
app.MapStatsEndpoints();
app.MapHealthEndpoints();

await app.RunAsync();

public partial class Program;
