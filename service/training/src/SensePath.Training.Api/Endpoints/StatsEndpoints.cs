using SensePath.Training.Application;

namespace SensePath.Training.Api.Endpoints;

public sealed record DayValue(DateOnly Day, long Value);

/// <summary>
/// The admin dashboard shape every service answers on <c>GET /admin/stats</c>: named counters and
/// per-day series for the last <see cref="Days"/> days (UTC, oldest first, missing days as 0).
/// </summary>
public sealed record StatsResponse(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<DayValue>> Daily)
{
    public const int Days = 30;

    public static StatsResponse From(StatsSnapshot snapshot, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        return new(snapshot.Counters, snapshot.Events.ToDictionary(e => e.Key, e => PerDay(e.Value, now), StringComparer.Ordinal));
    }

    public static IReadOnlyList<DayValue> PerDay(IEnumerable<(DateTimeOffset At, long Value)> values, DateTimeOffset now)
    {
        var today = DateOnly.FromDateTime(now.UtcDateTime);
        var first = today.AddDays(1 - Days);
        var sums = values
            .Select(v => (Day: DateOnly.FromDateTime(v.At.UtcDateTime), v.Value))
            .Where(v => v.Day >= first && v.Day <= today)
            .GroupBy(v => v.Day)
            .ToDictionary(g => g.Key, g => g.Sum(v => v.Value));
        return [.. Enumerable.Range(0, Days).Select(i => first.AddDays(i)).Select(d => new DayValue(d, sums.GetValueOrDefault(d)))];
    }
}

internal static class StatsEndpoints
{
    public static IEndpointRouteBuilder MapStatsEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/admin/stats", async (ITrainingStore store, TimeProvider clock, CancellationToken ct) =>
            {
                var now = clock.GetUtcNow();
                return StatsResponse.From(await store.StatsAsync(now.AddDays(-StatsResponse.Days), ct), now);
            })
            .RequireAuthorization(p => p.RequireRole("admin"));
        return app;
    }
}
