using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using SensePath.Identity.Domain;
using SensePath.Messaging;

namespace SensePath.Identity.Infrastructure.Persistence;

/// <summary>
/// Applies migrations and makes sure every known role and a key for links exist, in the background, retrying while the
/// database is unreachable (e.g. PostgreSQL still starting). The process stays live meanwhile, so
/// Kubernetes does not restart it halfway through a migration; readiness turns green only when done.
/// </summary>
internal sealed partial class DatabaseInitializer(IServiceScopeFactory scopes, MigrationState state, ILogger<DatabaseInitializer> logger) : BackgroundService
{
    private static readonly TimeSpan MaxDelay = TimeSpan.FromSeconds(10);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var delay = TimeSpan.FromSeconds(1);
        for (var attempt = 1; !stoppingToken.IsCancellationRequested; attempt++)
        {
            try
            {
                await InitializeAsync(stoppingToken);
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
                LogInitializationFailed(logger, ex, attempt, delay);
                await Task.Delay(delay, stoppingToken).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
                delay = TimeSpan.FromTicks(Math.Min(delay.Ticks * 2, MaxDelay.Ticks));
            }
        }
    }

    private async Task InitializeAsync(CancellationToken cancellationToken)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityDb>();
        await db.Database.MigrateAsync(cancellationToken);

        var roles = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
        foreach (var role in Roles.All)
        {
            if (!await roles.RoleExistsAsync(role))
            {
                await roles.CreateAsync(new IdentityRole<Guid>(role) { Id = Guid.CreateVersion7() });
            }
        }

        // Reads the keys or makes the first one, so the first letter does not wait for it.
        scope.ServiceProvider.GetRequiredService<IDataProtectionProvider>().CreateProtector("start").Protect([]);

        // Tell devices and training about accounts already blocked before they began enforcing it. Idempotent.
        await scope.ServiceProvider.GetRequiredService<BlockBackfill>().RunAsync(cancellationToken);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Preparing the database failed (attempt {Attempt}); retrying in {Delay}")]
    private static partial void LogInitializationFailed(ILogger logger, Exception exception, int attempt, TimeSpan delay);
}
