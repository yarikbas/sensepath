using System.Collections.Concurrent;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Infrastructure.Users;

/// <summary>Five tries in fifteen minutes, counted in memory (one replica; a restart starts the count again).</summary>
internal sealed class LoginAttempts(TimeProvider clock) : ILoginAttempts
{
    public const int Limit = 5;

    public static readonly TimeSpan Window = TimeSpan.FromMinutes(15);

    private readonly ConcurrentDictionary<(string Email, string Place), (int Count, DateTimeOffset EndsAt)> _tries = new();
    private long _nextCleaning;

    public bool TryStart(string email, string place)
    {
        var now = clock.GetUtcNow();
        Clean(now);
        return _tries.AddOrUpdate(
            (Normalize(email), place),
            _ => (1, now + Window),
            (_, tries) => tries.EndsAt <= now ? (1, now + Window) : (Math.Min(tries.Count + 1, Limit + 1), tries.EndsAt)).Count <= Limit;
    }

    public void Succeeded(string email, string place) => _tries.TryRemove((Normalize(email), place), out _);

    public void Forget(string email)
    {
        var address = Normalize(email);
        foreach (var key in _tries.Keys.Where(k => k.Email == address))
        {
            _tries.TryRemove(key, out _);
        }
    }

    private static string Normalize(string email) => email.Trim().ToUpperInvariant();

    /// <summary>Now and then drops the old counts, or guesses at made-up addresses would fill the memory.</summary>
    private void Clean(DateTimeOffset now)
    {
        var due = Interlocked.Read(ref _nextCleaning);
        if (now.UtcTicks < due || Interlocked.CompareExchange(ref _nextCleaning, (now + Window).UtcTicks, due) != due)
        {
            return;
        }

        foreach (var old in _tries.Where(t => t.Value.EndsAt <= now))
        {
            _tries.TryRemove(old);
        }
    }
}
