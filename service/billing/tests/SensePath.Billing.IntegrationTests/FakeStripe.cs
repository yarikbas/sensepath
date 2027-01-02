using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Billing.Infrastructure.Payments;
using Stripe;

namespace SensePath.Billing.IntegrationTests;

/// <summary>Stands in for api.stripe.com: keeps the checkout sessions it was asked to open and signs events like Stripe.</summary>
internal sealed class FakeStripe : HttpMessageHandler
{
    public const string SecretKey = "sk_test_sensepath";
    public const string WebhookSecret = "whsec_sensepath";

    private readonly Dictionary<string, JsonObject> _sessions = new(StringComparer.Ordinal);

    /// <summary>The form fields of the last request that opened a session.</summary>
    public Dictionary<string, string> Asked { get; private set; } = [];

    public string? IdempotencyKey { get; private set; }

    /// <summary>What happens instead of an answer.</summary>
    public Func<Task>? Broken { get; set; }

    /// <summary>Registers the fake in place of the network.</summary>
    public void Install(IServiceCollection services) =>
        services.AddHttpClient(StripeProvider.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => this);

    public JsonObject Session(string id) => _sessions[id];

    /// <summary>The person typed a card and Stripe took the money.</summary>
    public JsonObject Pay(string id)
    {
        _sessions[id]["status"] = "complete";
        _sessions[id]["payment_status"] = "paid";
        return _sessions[id];
    }

    public static JsonObject Event(string type, JsonObject about) => new()
    {
        ["id"] = "evt_1",
        ["object"] = "event",
        ["api_version"] = "2020-08-27", // the account's own version, not the library's
        ["type"] = type,
        ["livemode"] = false,
        ["data"] = new JsonObject { ["object"] = about.DeepClone() },
    };

    public static string Sign(string body, string secret = WebhookSecret, DateTimeOffset? at = null) =>
        EventUtility.GenerateSignatureHeader(body, secret, (at ?? DateTimeOffset.UtcNow).ToUnixTimeSeconds());

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (Broken is not null)
        {
            await Broken();
            throw new HttpRequestException("no route to Stripe");
        }

        request.Headers.Authorization!.ToString().ShouldBe($"Bearer {SecretKey}");
        if (request.Method == HttpMethod.Get)
        {
            return _sessions.TryGetValue(request.RequestUri!.Segments[^1], out var found)
                ? Json(HttpStatusCode.OK, found)
                : Json(HttpStatusCode.NotFound, new JsonObject { ["error"] = new JsonObject { ["type"] = "invalid_request_error", ["code"] = "resource_missing", ["message"] = "No such session" } });
        }

        if (request.RequestUri!.Segments is [.., var closing, "expire"])
        {
            var session = _sessions[closing.TrimEnd('/')];
            if (session["status"]!.GetValue<string>() != "open")
            {
                return Json(HttpStatusCode.BadRequest, new JsonObject { ["error"] = new JsonObject { ["type"] = "invalid_request_error", ["message"] = "Only Checkout Sessions with a status in [\"open\"] can be expired." } });
            }

            session["status"] = "expired";
            return Json(HttpStatusCode.OK, session);
        }

        request.RequestUri.AbsolutePath.ShouldBe("/v1/checkout/sessions");
        Asked = QueryHelpers.ParseQuery(await request.Content!.ReadAsStringAsync(cancellationToken)).ToDictionary(f => f.Key, f => f.Value.ToString());
        IdempotencyKey = request.Headers.GetValues("Idempotency-Key").Single();
        var id = $"cs_test_{_sessions.Count + 1}";
        _sessions[id] = new JsonObject
        {
            ["id"] = id,
            ["object"] = "checkout.session",
            ["url"] = $"https://checkout.stripe.com/c/pay/{id}#open",
            ["client_reference_id"] = Asked["client_reference_id"],
            ["amount_total"] = long.Parse(Asked["line_items[0][price_data][unit_amount]"], System.Globalization.CultureInfo.InvariantCulture),
            ["currency"] = Asked["line_items[0][price_data][currency]"],
            ["status"] = "open",
            ["payment_status"] = "unpaid",
        };
        return Json(HttpStatusCode.OK, _sessions[id]);
    }

    private static HttpResponseMessage Json(HttpStatusCode status, JsonObject body) =>
        new(status) { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
}
