using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using SensePath.Catalog.Application;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Catalog.Infrastructure.Storage;
using SensePath.Messaging;

namespace SensePath.Catalog.Infrastructure.Starter;

/// <summary>Runs <see cref="StarterImport"/> after a start until the ready-made dataset is in place.</summary>
internal sealed partial class StarterImporter(
    IServiceScopeFactory scopes, MigrationState migrations, StorageState storage, TimeProvider clock, ILogger<StarterImporter> logger) : BackgroundService
{
    private static readonly TimeSpan Pause = TimeSpan.FromSeconds(5);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!await TryAsync(stoppingToken))
        {
            await Task.Delay(Pause, clock, stoppingToken);
        }
    }

    private async Task<bool> TryAsync(CancellationToken ct)
    {
        if (!migrations.Completed || !storage.Ready)
        {
            return false;
        }

        try
        {
            await using var scope = scopes.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<StarterImport>().RunAsync(ct);
        }
#pragma warning disable CA1031 // e.g. storage is restarting, or another replica was faster: the next try does the rest.
        catch (Exception ex) when (!ct.IsCancellationRequested)
#pragma warning restore CA1031
        {
            LogFailed(logger, ex);
            return false;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Importing the ready-made dataset failed; trying again")]
    private static partial void LogFailed(ILogger logger, Exception exception);
}
