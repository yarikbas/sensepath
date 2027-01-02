using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SensePath.Billing.Application;
using SensePath.Billing.Infrastructure.Events;
using SensePath.Billing.Infrastructure.Payments;
using SensePath.Billing.Infrastructure.Persistence;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;

namespace SensePath.Billing.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddBillingInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("BillingDb")
            ?? throw new InvalidOperationException("ConnectionStrings:BillingDb is required.");
        services.AddDbContext<BillingDb>(options => options.UseNpgsql(connectionString));
        services.TryAddSingleton(TimeProvider.System);
        services.Configure<PaymentOptions>(configuration.GetSection(PaymentOptions.SectionName));
        var provider = configuration[$"{PaymentOptions.SectionName}:Provider"] ?? "Fake";
        if (string.Equals(provider, "LiqPay", StringComparison.OrdinalIgnoreCase))
        {
            services.AddSingleton<IPaymentProvider, LiqPayProvider>();
        }
        else if (string.Equals(provider, "Stripe", StringComparison.OrdinalIgnoreCase))
        {
            services.AddHttpClient(StripeProvider.HttpClientName, c => c.Timeout = TimeSpan.FromSeconds(15));
            services.AddSingleton<IPaymentProvider, StripeProvider>();
        }
        else if (string.Equals(provider, "Fake", StringComparison.OrdinalIgnoreCase))
        {
            services.AddSingleton<IPaymentProvider, FakePaymentProvider>();
        }
        else
        {
            throw new InvalidOperationException($"Unknown Payments:Provider '{provider}' (use Fake, Stripe or LiqPay).");
        }

        services.AddScoped<IBillingStore, BillingStore>();
        services.AddScoped<BillingService>();
        services.AddPeriodicJob<BillingService>(TimeSpan.FromHours(1), (billing, ct) => billing.CloseAbandonedAsync(payerId: null, ct));
        services.AddEventInbox<BillingDb>(configuration)
            .Handle<UserRegistered, UserEventsHandler>()
            .Handle<UserDeleted, UserEventsHandler>()
            .Handle<DatasetReady, CatalogEventsHandler>()
            .Handle<PhotosChecked, CatalogEventsHandler>();
        services.AddSingleton<MigrationState>();
        services.AddHostedService<DatabaseMigrator>();
        services.AddHealthChecks().AddCheck<MigrationHealthCheck>("migrations", tags: ["ready"]);
        return services;
    }
}
