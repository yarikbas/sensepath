using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SensePath.Support.Application;
using SensePath.Support.Infrastructure.Persistence;

namespace SensePath.Support.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddSupportInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("SupportDb")
            ?? throw new InvalidOperationException("ConnectionStrings:SupportDb is required.");
        services.AddDbContext<SupportDb>(options => options.UseNpgsql(connectionString));
        services.TryAddSingleton(TimeProvider.System);
        services.AddScoped<ISupportStore, SupportStore>();
        services.AddScoped<SupportService>();
        services.AddSingleton<MigrationState>();
        services.AddHostedService<DatabaseMigrator>();
        services.AddHealthChecks().AddCheck<MigrationHealthCheck>("migrations", tags: ["ready"]);
        return services;
    }
}
