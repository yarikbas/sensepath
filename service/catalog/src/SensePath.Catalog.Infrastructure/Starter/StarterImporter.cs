using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using SensePath.Catalog.Application;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Catalog.Infrastructure.Storage;
using SensePath.Messaging;

namespace SensePath.Catalog.Infrastructure.Starter;

/// <summary>
/// Runs after a start until the ready-made dataset is in place (<see cref="StarterImport"/>), and then until the packs
/// are (<see cref="CataloguePackImport"/>).
/// </summary>
internal sealed partial class StarterImporter(
    IServiceScopeFactory scopes, MigrationState migrations, StorageState storage, TimeProvider clock, ILogger<StarterImporter> logger) : BackgroundService
{
    private static readonly TimeSpan Pause = TimeSpan.FromSeconds(5);

    /// <summary>Packs come over the internet, which may be away for long.</summary>
    private static readonly TimeSpan PauseAfterFailure = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await RepeatAsync(s => s.GetRequiredService<StarterImport>().RunAsync(stoppingToken), Pause, stoppingToken);
        await RepeatAsync(s => s.GetRequiredService<CataloguePackImport>().RunAsync(stoppingToken), PauseAfterFailure, stoppingToken);
    }

    private async Task RepeatAsync(Func<IServiceProvider, Task<bool>> import, TimeSpan pauseAfterFailure, CancellationToken ct)
    {
        while (await TryAsync(import, ct) is var done && done is not true)
        {
            await Task.Delay(done is null ? pauseAfterFailure : Pause, clock, ct);
        }
    }

    /// <returns><c>null</c> after a failure.</returns>
    private async Task<bool?> TryAsync(Func<IServiceProvider, Task<bool>> import, CancellationToken ct)
    {
        if (!migrations.Completed || !storage.Ready)
        {
            return false;
        }

        try
        {
            await using var scope = scopes.CreateAsyncScope();
            return await import(scope.ServiceProvider);
        }
#pragma warning disable CA1031 // e.g. storage is restarting, or another replica was faster: the next try does the rest.
        catch (Exception ex) when (!ct.IsCancellationRequested)
#pragma warning restore CA1031
        {
            LogFailed(logger, ex);
            return null;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Importing ready-made photos failed; trying again")]
    private static partial void LogFailed(ILogger logger, Exception exception);
}
