using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Application;
using SensePath.Training.Infrastructure.Compute;
using SensePath.Training.Infrastructure.Events;
using SensePath.Training.Infrastructure.Persistence;
using SensePath.Training.Infrastructure.Storage;

namespace SensePath.Training.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddTrainingInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("TrainingDb")
            ?? throw new InvalidOperationException("ConnectionStrings:TrainingDb is required.");
        services.AddDbContext<TrainingDb>(options => options.UseNpgsql(connectionString));
        services.TryAddSingleton(TimeProvider.System);
        services.AddScoped<ITrainingStore, TrainingStore>();
        services.AddGrpcClient<SensePath.Contracts.Billing.V1.EntitlementsService.EntitlementsServiceClient>(o =>
            o.Address = new Uri(configuration["Billing:GrpcUrl"] ?? "http://localhost:8081"));
        services.TryAddScoped<IEntitlements, Billing.GrpcEntitlements>();
        services.AddScoped<TrainingService>();
        services.AddScoped<WorkerReports>();
        services.AddScoped<Deletion>();
        services.AddScoped<Blocking>();
        services.AddScoped<ComputersService>();
        services.AddScoped<WaitingJobs>();
        services.AddScoped<ComputerJobs>();
        services.AddSingleton<ManifestPhotos>();
        services.Configure<ComputeOptions>(configuration.GetSection(ComputeOptions.SectionName));
        services.Configure<StorageOptions>(configuration.GetSection(StorageOptions.SectionName));
        services.TryAddSingleton<ITrainingFiles, S3TrainingFiles>();
        services.AddScoped<IComputeProvider, LocalWorkerCompute>();
        services.AddScoped<ITrainingEvents, TrainingEvents>();
        services.AddEventOutbox<TrainingDb>(configuration);
        services.AddEventInbox<TrainingDb>(configuration)
            .Handle<DatasetReady, DatasetReadyHandler>()
            .Handle<DatasetDeleted, DeletionHandler>()
            .Handle<UserDeleted, DeletionHandler>()
            .Handle<UserBlocked, BlockHandler>()
            .Handle<UserUnblocked, BlockHandler>()
            .Handle<TrainingStarted, WorkerEventsHandler>()
            .Handle<TrainingProgress, WorkerEventsHandler>()
            .Handle<TrainingSucceeded, WorkerEventsHandler>()
            .Handle<TrainingFailed, WorkerEventsHandler>();
        services.Configure<StarterOptions>(configuration.GetSection(StarterOptions.SectionName));
        services.TryAddSingleton<IStarterModelFile, StarterModelFile>();
        services.AddPeriodicJob<StarterModelImport>(TimeSpan.FromMinutes(1), (import, ct) => import.RunAsync(ct));
        services.AddPeriodicJob<QuietJobs>(TimeSpan.FromMinutes(10), (jobs, ct) => jobs.FailAsync(ct));
        services.AddSingleton<MigrationState>();
        services.AddHostedService<DatabaseMigrator>();
        services.AddHealthChecks().AddCheck<MigrationHealthCheck>("migrations", tags: ["ready"]);
        return services;
    }
}
