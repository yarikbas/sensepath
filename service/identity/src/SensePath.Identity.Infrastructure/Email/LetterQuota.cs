using System.Threading.RateLimiting;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Infrastructure.Email;

/// <summary>Three letters an hour per account, counted in memory (one replica; a restart starts the count again).</summary>
internal sealed class LetterQuota : ILetterQuota, IDisposable
{
    private readonly PartitionedRateLimiter<Guid> _limiter = PartitionedRateLimiter.Create<Guid, Guid>(userId =>
        RateLimitPartition.GetFixedWindowLimiter(
            userId,
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 3, Window = TimeSpan.FromHours(1), QueueLimit = 0 }));

    public bool TryTake(Guid userId)
    {
        using var lease = _limiter.AttemptAcquire(userId);
        return lease.IsAcquired;
    }

    public void Dispose() => _limiter.Dispose();
}
