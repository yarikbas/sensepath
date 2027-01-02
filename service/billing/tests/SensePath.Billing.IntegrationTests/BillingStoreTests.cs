using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using SensePath.Billing.Infrastructure.Persistence;

namespace SensePath.Billing.IntegrationTests;

[Collection("books")]
public sealed class BillingStoreTests(BillingApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task The_first_two_visitors_may_come_at_the_same_moment()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var address = new NpgsqlConnectionStringBuilder(scope.ServiceProvider.GetRequiredService<BillingDb>().Database.GetConnectionString())
        {
            Database = $"new_{Guid.NewGuid():N}",
        };
        var options = new DbContextOptionsBuilder<BillingDb>().UseNpgsql(address.ConnectionString).Options;
        await using var first = new BillingDb(options);
        await using var second = new BillingDb(options);
        await first.Database.MigrateAsync(Ct);
        var stores = new[] { new BillingStore(first), new BillingStore(second) };

        foreach (var store in stores)
        {
            (await store.SettingsAsync(Ct)).TrialDays.ShouldBe(30);
        }

        foreach (var store in stores)
        {
            await Should.NotThrowAsync(() => store.SaveAsync(Ct));
        }
    }
}
