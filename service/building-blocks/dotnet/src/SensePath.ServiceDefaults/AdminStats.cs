using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace SensePath.ServiceDefaults;

public sealed record DayValue(DateOnly Day, long Value);

/// <summary>
/// The admin report every service answers on <c>GET /admin/stats?from=&amp;to=</c>: named counters as they are now, and
/// a value for every day of the period (UTC, oldest first, missing days as 0). Both days belong to the period.
/// </summary>
public sealed record StatsResponse(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<DayValue>> Daily);

/// <summary>Reads the numbers of one service: its counters, and what happened since a moment.</summary>
public delegate Task<(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events)>
    ReadStats<in TStore>(TStore store, DateTimeOffset since, CancellationToken cancellationToken);

public static class AdminStatsExtensions
{
    /// <summary>The period when the admin chooses none.</summary>
    public const int DefaultDays = 30;

    /// <summary>A year and a leap day.</summary>
    public const int MostDays = 366;

    public static IEndpointConventionBuilder MapAdminStats<TStore>(this IEndpointRouteBuilder app, ReadStats<TStore> read)
        where TStore : notnull
    {
        // Named here and not in the call: the ASP.NET analyzer fails on a lambda with a generic parameter.
        var answer = (DateOnly? from, DateOnly? to, [FromServices] TStore store, TimeProvider clock, CancellationToken ct) =>
            AnswerAsync(from, to, clock, since => read(store, since, ct));
        return app.MapGet("/admin/stats", answer).RequireAnyRole(SiteRoles.Admin).WithTags("Admin");
    }

    private static async Task<Results<Ok<StatsResponse>, ValidationProblem>> AnswerAsync(
        DateOnly? from,
        DateOnly? to,
        TimeProvider clock,
        Func<DateTimeOffset, Task<(IReadOnlyDictionary<string, long>, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>)>> read)
    {
        var last = to ?? DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        var first = from ?? DateOnly.FromDayNumber(Math.Max(0, last.DayNumber + 1 - DefaultDays));
        var days = last.DayNumber - first.DayNumber + 1;
        if (days is < 1 or > MostDays || first == DateOnly.MinValue)
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]> { ["from"] = ["InvalidPeriod"] });
        }

        var (counters, events) = await read(new DateTimeOffset(first, TimeOnly.MinValue, TimeSpan.Zero));
        return TypedResults.Ok(new StatsResponse(counters, events.ToDictionary(e => e.Key, e => PerDay(e.Value, first, days), StringComparer.Ordinal)));
    }

    private static IReadOnlyList<DayValue> PerDay(IEnumerable<(DateTimeOffset At, long Value)> values, DateOnly first, int days)
    {
        var sums = values
            .GroupBy(v => DateOnly.FromDateTime(v.At.UtcDateTime))
            .ToDictionary(g => g.Key, g => g.Sum(v => v.Value));
        return [.. Enumerable.Range(0, days).Select(i => first.AddDays(i)).Select(d => new DayValue(d, sums.GetValueOrDefault(d)))];
    }
}
