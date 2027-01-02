using System.Threading.RateLimiting;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Infrastructure.Email;

/// <summary>
/// Five letters an hour per account and purpose, and five requests of strangers per address, counted in memory (one
/// replica; a restart starts the count again).
/// </summary>
internal sealed class LetterQuota : ILetterQuota, IDisposable
{
    private readonly PartitionedRateLimiter<(Guid, LetterPurpose)> _limiter =
        PartitionedRateLimiter.Create<(Guid, LetterPurpose), (Guid, LetterPurpose)>(share =>
            RateLimitPartition.GetFixedWindowLimiter(
                share,
                _ => FiveAnHour()));

    private readonly PartitionedRateLimiter<string> _addresses =
        PartitionedRateLimiter.Create<string, string>(address => RateLimitPartition.GetFixedWindowLimiter(address, _ => FiveAnHour()));

    public bool TryTakeForAddress(string email)
    {
        using var lease = _addresses.AttemptAcquire(email.Trim().ToUpperInvariant());
        return lease.IsAcquired;
    }

    public bool TryTake(Guid userId, LetterPurpose purpose)
    {
        using var lease = _limiter.AttemptAcquire((userId, purpose));
        return lease.IsAcquired;
    }

    private static FixedWindowRateLimiterOptions FiveAnHour() =>
        new() { PermitLimit = 5, Window = TimeSpan.FromHours(1), QueueLimit = 0 };

    public void Dispose()
    {
        _limiter.Dispose();
        _addresses.Dispose();
    }
}
