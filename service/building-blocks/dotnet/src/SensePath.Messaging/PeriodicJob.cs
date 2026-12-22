using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace SensePath.Messaging;

public static class PeriodicJobExtensions
{
    /// <summary>
    /// Runs a housekeeping job in the background, in a scope of its own: first a minute after the start (migrations
    /// go first), then every <paramref name="interval"/>. Every replica runs it, so running it twice must do no harm.
    /// </summary>
    public static IServiceCollection AddPeriodicJob<TJob>(this IServiceCollection services, TimeSpan interval, Func<TJob, CancellationToken, Task> run)
        where TJob : class
    {
        services.TryAddScoped<TJob>();
        services.TryAddEnumerable(ServiceDescriptor.Singleton<IHostedService, PeriodicJob<TJob>>(sp => new PeriodicJob<TJob>(
            sp.GetRequiredService<IServiceScopeFactory>(), interval, run, sp.GetRequiredService<TimeProvider>(), sp.GetRequiredService<ILogger<PeriodicJob<TJob>>>())));
        return services;
    }
}

internal sealed partial class PeriodicJob<TJob>(
    IServiceScopeFactory scopes,
    TimeSpan interval,
    Func<TJob, CancellationToken, Task> run,
    TimeProvider clock,
    ILogger<PeriodicJob<TJob>> logger) : BackgroundService
    where TJob : class
{
    private static readonly TimeSpan FirstRun = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        for (var pause = FirstRun; ; pause = interval)
        {
            await Task.Delay(pause, clock, stoppingToken);
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await run(scope.ServiceProvider.GetRequiredService<TJob>(), stoppingToken);
            }
#pragma warning disable CA1031 // e.g. the database is restarting: the next run does the rest.
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
#pragma warning restore CA1031
            {
                LogFailed(logger, ex, typeof(TJob).Name);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Job} failed; it runs again later")]
    private static partial void LogFailed(ILogger logger, Exception exception, string job);
}
