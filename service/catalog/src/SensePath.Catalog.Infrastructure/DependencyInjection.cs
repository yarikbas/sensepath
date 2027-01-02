using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SensePath.Catalog.Application;
using SensePath.Catalog.Infrastructure.Events;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Catalog.Infrastructure.Starter;
using SensePath.Catalog.Infrastructure.Storage;
using SensePath.Contracts.Identity.V1;
using SensePath.Contracts.Media.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddCatalogInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("CatalogDb")
            ?? throw new InvalidOperationException("ConnectionStrings:CatalogDb is required.");
        services.AddDbContext<CatalogDb>(options => options.UseNpgsql(connectionString));
        services.TryAddSingleton(TimeProvider.System);
        services.AddScoped<ICatalogStore, CatalogStore>();
        services.AddScoped<CatalogService>();
        services.AddScoped<ImageService>();
        services.AddScoped<CheckingService>();
        services.AddScoped<AnnotatorService>();
        services.AddScoped<ReadyDatasets>();
        services.AddScoped<StarterService>();
        services.AddScoped<StarterImport>();
        services.Configure<StarterOptions>(configuration.GetSection(StarterOptions.SectionName));
        services.AddSingleton<IStarterContent, StarterFiles>();
        services.AddScoped<CataloguePackImport>();
        services.Configure<CataloguePackOptions>(configuration.GetSection(CataloguePackOptions.SectionName));
        services.AddHttpClient(HttpCataloguePacks.HttpClientName).RemoveAllLoggers(); // four lines for every photo
        services.AddSingleton<ICataloguePacks, HttpCataloguePacks>();
        services.AddScoped<ICatalogEvents, CatalogEvents>();
        services.AddEventOutbox<CatalogDb>(configuration);
        services.AddEventInbox<CatalogDb>(configuration)
            .Handle<ImageProcessed, MediaResultHandler>()
            .Handle<ImageRejected, MediaResultHandler>()
            .Handle<UserDeleted, UserDeletedHandler>();

        services.AddPeriodicJob<Leftovers>(TimeSpan.FromMinutes(1), (leftovers, ct) => leftovers.CleanAsync(ct));
        services.AddPeriodicJob<CatalogService>(TimeSpan.FromMinutes(10), (catalog, ct) => catalog.CollectWantedAsync(ct));
        services.AddPeriodicJob<StaleUploads>(TimeSpan.FromHours(1), (uploads, ct) => uploads.CleanAsync(ct));

        services.Configure<StorageOptions>(configuration.GetSection(StorageOptions.SectionName));
        services.AddSingleton<S3BlobStorage>();
        services.AddSingleton<IBlobStorage>(sp => sp.GetRequiredService<S3BlobStorage>());
        services.AddSingleton<StorageState>();
        services.AddHostedService<StorageInitializer>();
        services.AddHealthChecks().AddCheck<StorageHealthCheck>("storage", tags: ["ready"]);
        services.AddSingleton<MigrationState>();
        services.AddHostedService<DatabaseMigrator>();
        services.AddHostedService<StarterImporter>();
        services.AddHealthChecks().AddCheck<MigrationHealthCheck>("migrations", tags: ["ready"]);
        return services;
    }
}
