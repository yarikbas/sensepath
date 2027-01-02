using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Contracts.Packager.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Devices.Application;
using SensePath.Devices.Infrastructure.Events;
using SensePath.Devices.Infrastructure.Persistence;
using SensePath.Devices.Infrastructure.Storage;
using SensePath.Devices.Infrastructure.Training;
using SensePath.Messaging;

namespace SensePath.Devices.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddDevicesInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("DevicesDb")
            ?? throw new InvalidOperationException("ConnectionStrings:DevicesDb is required.");
        services.AddDbContext<DevicesDb>(options => options.UseNpgsql(connectionString));
        services.TryAddSingleton(TimeProvider.System);
        services.Configure<StorageOptions>(configuration.GetSection(StorageOptions.SectionName));
        services.Configure<PackagingOptions>(configuration.GetSection(PackagingOptions.SectionName));
        services.Configure<TrainingOptions>(configuration.GetSection(TrainingOptions.SectionName));
        services.TryAddSingleton<IModelTrainer, PretendTrainer>();
        services.TryAddSingleton<IPackageFiles, S3PackageFiles>();
        services.TryAddSingleton<ISigningKeys, S3SigningKeys>();
        services.AddGrpcClient<SensePath.Contracts.Billing.V1.EntitlementsService.EntitlementsServiceClient>(o =>
            o.Address = new Uri(configuration["Billing:GrpcUrl"] ?? "http://localhost:8081"));
        services.TryAddScoped<IEntitlements, Billing.GrpcEntitlements>();
        services.AddScoped<IDevicesStore, DevicesStore>();
        services.AddScoped<IDeviceEvents, DeviceEvents>();
        services.AddScoped<DevicesService>();
        services.AddScoped<PackageResults>();
        services.AddEventOutbox<DevicesDb>(configuration);
        services.AddEventInbox<DevicesDb>(configuration)
            .Handle<ModelPublished, ModelEventsHandler>()
            .Handle<ModelUnpublished, ModelEventsHandler>()
            .Handle<PackageBuilt, PackageEventsHandler>()
            .Handle<PackageFailed, PackageEventsHandler>()
            .Handle<DatasetReady, DatasetEventsHandler>()
            .Handle<PersonalItemReady, DatasetEventsHandler>()
            .Handle<PersonalItemRemoved, DatasetEventsHandler>()
            .Handle<WantedThingCollected, DatasetEventsHandler>()
            .Handle<DatasetDeleted, DeletionHandler>()
            .Handle<UserDeleted, DeletionHandler>()
            .Handle<UserBlocked, BlockHandler>()
            .Handle<UserUnblocked, BlockHandler>();
        services.AddPeriodicJob<ConfigurationsService>(TimeSpan.FromSeconds(10), (configurations, ct) => configurations.FinishTrainingsAsync(ct));
        services.AddPeriodicJob<PackageResults>(TimeSpan.FromMinutes(10), (results, ct) => results.GiveUpAsync(ct));
        services.AddPeriodicJob<DevicesService>(TimeSpan.FromMinutes(10), (devices, ct) => devices.ForgetVisibleAsync(ct));
        services.AddSingleton<MigrationState>();
        services.AddHostedService<DatabaseMigrator>();
        services.AddHealthChecks().AddCheck<MigrationHealthCheck>("migrations", tags: ["ready"]);
        return services;
    }
}
