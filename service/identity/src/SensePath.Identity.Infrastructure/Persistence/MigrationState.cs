using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace SensePath.Identity.Infrastructure.Persistence;

/// <summary>Set once the database schema is up to date and the roles exist.</summary>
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
