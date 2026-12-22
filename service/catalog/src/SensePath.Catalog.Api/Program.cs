using SensePath.Catalog.Api;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Infrastructure;
using SensePath.ServiceDefaults;

var builder = WebApplication.CreateBuilder(args);

builder.AddServiceDefaults("catalog", "Npgsql");
builder.Services.AddOpenApi();
builder.Services.AddExceptionHandler<CatalogExceptionHandler>();
builder.Services.AddCatalogInfrastructure(builder.Configuration);
builder.Services.AddIdentityJwt(builder.Configuration);
builder.Services.AddHealthChecks()
    .AddNpgSql(sp => builder.Configuration.GetConnectionString("CatalogDb")!, name: "postgres", tags: [ServiceDefaultsExtensions.ReadyTag]);

var app = builder.Build();

app.UseExceptionHandler();
app.UseAuthentication();
app.UseAuthorization();

app.MapOpenApi();
app.MapClassEndpoints();
app.MapDatasetEndpoints();
app.MapImageEndpoints();
app.MapLabelingEndpoints();
app.MapStarterEndpoints();
app.MapStatsEndpoints();
app.MapHealthEndpoints();

await app.RunAsync();

public partial class Program;
