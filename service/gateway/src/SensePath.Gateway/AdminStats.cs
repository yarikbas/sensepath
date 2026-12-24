using System.Net;
using System.Text.Json;

namespace SensePath.Gateway;

/// <summary>
/// <c>GET /api/admin/stats?from=&amp;to=</c>: asks every service for its own <c>/admin/stats</c> in parallel with the
/// admin's token and returns them together. Services never share a database, so the gateway is the
/// one place that sees all numbers. The services check the period themselves. A service that does not answer in time is listed as unavailable.
/// </summary>
internal static class AdminStats
{
    public const string ClientName = "admin-stats";

    public static readonly IReadOnlyList<string> Services = ["identity", "catalog", "training", "devices", "billing", "support"];

    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

    public static IEndpointRouteBuilder MapAdminStats(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/admin/stats", async (HttpContext context, IHttpClientFactory clients, IConfiguration configuration, CancellationToken ct) =>
            {
                var authorization = context.Request.Headers.Authorization.ToString();
                var client = clients.CreateClient(ClientName);
                var period = QueryString.Create(context.Request.Query.Where(q => q.Key is "from" or "to")).ToUriComponent();
                var answers = await Task.WhenAll(Services.Select(name => FetchAsync(client, configuration, name, period, authorization, ct)));
                if (answers.Any(a => a.Refused))
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]> { ["from"] = ["InvalidPeriod"] });
                }

                return Results.Json(new
                {
                    services = answers.ToDictionary(a => a.Name, a => a.Stats),
                    unavailable = answers.Where(a => a.Stats is null).Select(a => a.Name).ToList(),
                });
            })
            .RequireAuthorization(GatewaySetup.AdminPolicy);
        return app;
    }

    private static async Task<(string Name, JsonElement? Stats, bool Refused)> FetchAsync(HttpClient client, IConfiguration configuration, string name, string period, string authorization, CancellationToken ct)
    {
        var address = configuration[$"ReverseProxy:Clusters:{name}:Destinations:primary:Address"];
        if (string.IsNullOrEmpty(address))
        {
            return (name, null, false);
        }

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(Timeout);
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(new Uri(address), $"admin/stats{period}"));
            request.Headers.TryAddWithoutValidation("Authorization", authorization);
            using var response = await client.SendAsync(request, timeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                return (name, null, response.StatusCode == HttpStatusCode.BadRequest);
            }

            await using var body = await response.Content.ReadAsStreamAsync(timeout.Token);
            using var doc = await JsonDocument.ParseAsync(body, cancellationToken: timeout.Token);
            return (name, doc.RootElement.Clone(), false);
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException)
        {
            if (ct.IsCancellationRequested)
            {
                throw;
            }

            return (name, null, false);
        }
    }
}
