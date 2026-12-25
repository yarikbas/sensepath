using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace SensePath.ServiceDefaults.Tests;

/// <summary><c>GET /admin/stats</c>, the same in every service: numbers for a period the admin chooses.</summary>
public sealed class AdminStatsTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 24, 9, 0, 0, TimeSpan.Zero);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    internal sealed class Shop
    {
        public DateTimeOffset? AskedSince { get; private set; }

        public (IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events) Stats(DateTimeOffset since)
        {
            AskedSince = since;
            (DateTimeOffset At, long Value)[] sales =
            [
                (new(2026, 11, 30, 23, 59, 59, TimeSpan.Zero), 100),
                (new(2026, 12, 1, 0, 0, 0, TimeSpan.Zero), 1),
                (new(2026, 12, 3, 1, 30, 0, TimeSpan.FromHours(2)), 2), // still 2 December in UTC
                (new(2026, 12, 3, 23, 59, 59, TimeSpan.Zero), 4),
                (new(2026, 12, 4, 0, 0, 0, TimeSpan.Zero), 1000),
            ];
            return (new Dictionary<string, long> { ["sold"] = 7 }, new Dictionary<string, IReadOnlyList<(DateTimeOffset, long)>> { ["sales"] = sales });
        }
    }

    private static async Task<HttpResponseMessage> AskAsync(string query, Shop? shop = null, string role = "admin")
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddRequestErrors();
        builder.Services.AddSingleton(shop ?? new Shop());
        builder.Services.AddSingleton<TimeProvider>(new StoppedClock());
        builder.Services.AddAuthorization().AddAuthentication("test").AddScheme<AuthenticationSchemeOptions, RoleHeader>("test", null);
        await using var app = builder.Build();
        app.UseExceptionHandler();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapAdminStats<Shop>((s, since, _) => Task.FromResult(s.Stats(since)));
        await app.StartAsync(Ct);
        using var request = new HttpRequestMessage(HttpMethod.Get, $"/admin/stats{query}");
        request.Headers.Add("Role", role);
        return await app.GetTestClient().SendAsync(request, Ct);
    }

    [Fact]
    public async Task A_chosen_period_has_every_day_of_it_and_nothing_else()
    {
        var shop = new Shop();

        var response = await AskAsync("?from=2026-12-01&to=2026-12-03", shop);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var stats = (await response.Content.ReadFromJsonAsync<StatsResponse>(Ct)).ShouldNotBeNull();
        stats.Daily["sales"].ShouldBe([new(new(2026, 12, 1), 1), new(new(2026, 12, 2), 2), new(new(2026, 12, 3), 4)]);
        stats.Counters["sold"].ShouldBe(7);
        shop.AskedSince.ShouldBe(new DateTimeOffset(2026, 12, 1, 0, 0, 0, TimeSpan.Zero));
    }

    [Theory]
    [InlineData("", "2026-11-25", "2026-12-24")]
    [InlineData("?to=2026-12-03", "2026-11-04", "2026-12-03")]
    [InlineData("?from=2026-12-20", "2026-12-20", "2026-12-24")]
    [InlineData("?from=2025-12-24&to=2026-12-24", "2025-12-24", "2026-12-24")]
    public async Task Without_dates_it_is_the_last_thirty_days(string query, string first, string last)
    {
        var stats = (await (await AskAsync(query)).Content.ReadFromJsonAsync<StatsResponse>(Ct)).ShouldNotBeNull();

        stats.Daily["sales"][0].Day.ShouldBe(DateOnly.Parse(first, CultureInfo.InvariantCulture));
        stats.Daily["sales"][^1].Day.ShouldBe(DateOnly.Parse(last, CultureInfo.InvariantCulture));
    }

    [Theory]
    [InlineData("?from=2026-12-03&to=2026-12-01")] // backwards
    [InlineData("?from=2025-12-23&to=2026-12-24")] // more than a year
    [InlineData("?from=2027-01-01")] // begins after today
    [InlineData("?to=0001-01-01")]
    [InlineData("?from=0001-01-01&to=9999-12-31")]
    [InlineData("?from=yesterday")]
    public async Task A_period_that_makes_no_sense_is_refused(string query) =>
        (await AskAsync(query)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

    [Fact]
    public async Task Only_an_admin_gets_it() =>
        (await AskAsync("", role: "support")).StatusCode.ShouldBe(HttpStatusCode.Forbidden);

    private sealed class StoppedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class RoleHeader(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, Request.Headers["Role"].ToString())], "test"));
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(user, "test")));
        }
    }
}
