using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SensePath.Catalog.Application;
using SensePath.Catalog.Infrastructure.Persistence;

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
        services.AddHostedService<DatabaseMigrator>();
        return services;
    }
}
