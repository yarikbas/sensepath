using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace SensePath.Catalog.Infrastructure.Storage;

/// <summary>Creates the images bucket in the background, retrying while storage is still starting.</summary>
internal sealed partial class StorageInitializer(S3BlobStorage storage, StorageState state, ILogger<StorageInitializer> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var delay = TimeSpan.FromSeconds(1);
        for (var attempt = 1; !stoppingToken.IsCancellationRequested; attempt++)
        {
            try
            {
                await storage.EnsureBucketAsync(stoppingToken);
                state.Ready = true;
                return;
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
#pragma warning disable CA1031 // Any storage error is retried; readiness stays red meanwhile.
            catch (Exception ex)
#pragma warning restore CA1031
            {
                LogFailed(logger, ex, attempt);
                await Task.Delay(delay, stoppingToken).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
                delay = TimeSpan.FromSeconds(Math.Min(delay.TotalSeconds * 2, 10));
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Creating the images bucket failed (attempt {Attempt}); retrying")]
    private static partial void LogFailed(ILogger logger, Exception exception, int attempt);
}

internal sealed class StorageState
{
    public volatile bool Ready;
}

internal sealed class StorageHealthCheck(StorageState state) : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default) =>
        Task.FromResult(state.Ready ? HealthCheckResult.Healthy() : HealthCheckResult.Unhealthy("The images bucket is not ready yet."));
}
