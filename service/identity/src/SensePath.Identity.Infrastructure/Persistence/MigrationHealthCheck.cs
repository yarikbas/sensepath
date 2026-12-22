using Microsoft.Extensions.Diagnostics.HealthChecks;
using SensePath.Messaging;

namespace SensePath.Identity.Infrastructure.Persistence;

/// <summary>Readiness: no traffic until migrations are applied.</summary>
public sealed class MigrationHealthCheck(MigrationState state) : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default) =>
        Task.FromResult(state.Completed ? HealthCheckResult.Healthy() : HealthCheckResult.Unhealthy("Database migrations are not applied yet."));
}
