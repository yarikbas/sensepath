using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace SensePath.Training.Infrastructure.Persistence;

/// <summary>Set once the database schema is up to date.</summary>
public sealed class MigrationState
{
    private volatile bool _completed;

    public bool Completed => _completed;

    public void MarkCompleted() => _completed = true;
}

/// <summary>Readiness: no traffic until migrations are applied.</summary>
public sealed class MigrationHealthCheck(MigrationState state) : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default) =>
        Task.FromResult(state.Completed ? HealthCheckResult.Healthy() : HealthCheckResult.Unhealthy("Database migrations are not applied yet."));
}

/// <summary>
/// Applies EF Core migrations in the background and retries while the database is unreachable
/// (e.g. PostgreSQL still starting). The process stays live meanwhile, so Kubernetes does not
/// restart it; readiness turns green only when the schema is ready.
/// </summary>
internal sealed partial class DatabaseMigrator(IServiceScopeFactory scopes, MigrationState state, ILogger<DatabaseMigrator> logger) : BackgroundService
{
    private static readonly TimeSpan MaxDelay = TimeSpan.FromSeconds(10);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var delay = TimeSpan.FromSeconds(1);
        for (var attempt = 1; !stoppingToken.IsCancellationRequested; attempt++)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<TrainingDb>().Database.MigrateAsync(stoppingToken);
                state.MarkCompleted();
                return;
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
#pragma warning disable CA1031 // Any database error is retried; readiness stays red meanwhile.
            catch (Exception ex)
#pragma warning restore CA1031
            {
                LogMigrationFailed(logger, ex, attempt, delay);
                await Task.Delay(delay, stoppingToken).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
                delay = TimeSpan.FromTicks(Math.Min(delay.Ticks * 2, MaxDelay.Ticks));
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Applying migrations failed (attempt {Attempt}); retrying in {Delay}")]
    private static partial void LogMigrationFailed(ILogger logger, Exception exception, int attempt, TimeSpan delay);
}
