using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;
using Stripe;
using Stripe.Checkout;

namespace SensePath.Billing.Infrastructure.Payments;

/// <summary>
/// Stripe Checkout in test mode: Stripe opens a page for one payment, the person types a test card there, and no money
/// moves. The result comes twice: we ask for it when the payer returns, and Stripe posts a signed event to our callback.
/// </summary>
internal sealed partial class StripeProvider : IPaymentProvider
{
    public const string HttpClientName = "stripe";

    /// <summary>Old events are refused, so a recorded one cannot be sent again (Stripe's own default).</summary>
    private const long SignatureLifetimeSeconds = 300;

    private const string PaymentIdKey = "payment_id";

    /// <summary>A genuine event about something else: accepted, or Stripe would repeat it for hours.</summary>
    private static readonly PaymentNotice NothingToDo = new(Guid.Empty, PaymentResult.Processing, null, null);

    private readonly IHttpClientFactory _http;
    private readonly PaymentOptions _options;
    private readonly TimeProvider _clock;
    private readonly string _key;

    public StripeProvider(IHttpClientFactory http, IOptions<PaymentOptions> options, TimeProvider clock)
    {
        _http = http;
        _options = options.Value;
        _clock = clock;
        _key = _options.StripeSecretKey is { } key && TestKey().IsMatch(key)
            ? key
            : throw new InvalidOperationException("Payments:StripeSecretKey must be a secret test key (sk_test_..., rk_test_...): SensePath takes no real money.");
    }

    public string Name => "Stripe";

    public bool PayerReports => false;

    /// <summary>https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts: 0.50 USD.</summary>
    public long MinimumCents => 50;

    public async Task<CheckoutForm> CheckoutAsync(Payment payment, string description, CancellationToken cancellationToken)
    {
        var id = payment.Id.ToString();
        var session = await AskAsync(sessions => sessions.CreateAsync(
            new SessionCreateOptions
            {
                Mode = "payment",
                ClientReferenceId = id,
                PaymentIntentData = new() { Metadata = new() { [PaymentIdKey] = id } }, // Stripe copies it to the charge, and a refund is news about a charge
                LineItems =
                [
                    new()
                    {
                        Quantity = 1,
                        PriceData = new() { Currency = payment.Currency.ToLowerInvariant(), UnitAmount = payment.AmountCents, ProductData = new() { Name = description } },
                    },
                ],
                AllowedPaymentMethodTypes = ["card"], // answers at once; bank transfers take days
                AdaptivePricing = new() { Enabled = false }, // the sum must come back in our currency
                SuccessUrl = _options.ResultUrl + "?session_id={CHECKOUT_SESSION_ID}",
                CancelUrl = _options.ResultUrl + $"?paid=cancelled&payment={id}",
            },
            new RequestOptions { IdempotencyKey = id },
            cancellationToken));
        return new CheckoutForm(session.Url, new Dictionary<string, string>(), session.Id);
    }

    public async Task<PaymentNotice?> FindAsync(string reference, CancellationToken cancellationToken)
    {
        if (!TestSession().IsMatch(reference))
        {
            return null;
        }

        try
        {
            return About(await AskAsync(sessions => sessions.GetAsync(reference, cancellationToken: cancellationToken)));
        }
        catch (PaymentProviderException e) when (e.InnerException is StripeException { StripeError.Code: "resource_missing" })
        {
            return null;
        }
    }

    public async Task<PaymentNotice?> CloseAsync(string reference, CancellationToken cancellationToken)
    {
        if (!TestSession().IsMatch(reference))
        {
            return null;
        }

        try
        {
            return About(await AskAsync(sessions => sessions.ExpireAsync(reference, cancellationToken: cancellationToken)));
        }
        catch (PaymentProviderException e) when (e.InnerException is StripeException { StripeError.Type: "invalid_request_error" })
        {
            return await FindAsync(reference, cancellationToken); // it is closed already: paid or expired
        }
    }

    public PaymentNotice? Read(ProviderCallback callback)
    {
        if (string.IsNullOrEmpty(_options.StripeWebhookSecret) || !callback.Headers.TryGetValue("Stripe-Signature", out var signature))
        {
            return null;
        }

        try
        {
            var stripeEvent = EventUtility.ConstructEvent(
                callback.Body,
                signature,
                _options.StripeWebhookSecret,
                SignatureLifetimeSeconds,
                _clock.GetUtcNow().ToUnixTimeSeconds(),
                throwOnApiVersionMismatch: false); // the fields we read are the same in every version
            return stripeEvent.Data.Object switch
            {
                Session session => About(session),
                Stripe.Charge { Refunded: true } charge when Guid.TryParse(charge.Metadata?.GetValueOrDefault(PaymentIdKey), out var id) =>
                    new PaymentNotice(id, PaymentResult.Refunded, null, null),
                Stripe.Charge { AmountRefunded: > 0 } charge when Guid.TryParse(charge.Metadata?.GetValueOrDefault(PaymentIdKey), out var id) =>
                    new PaymentNotice(id, PaymentResult.PartlyRefunded, null, new Application.Charge(charge.AmountRefunded, charge.Currency.ToUpperInvariant())),
                _ => NothingToDo,
            };
        }
        catch (Exception e) when (e is StripeException or JsonException)
        {
            return null;
        }
    }

    private static PaymentNotice About(Session session)
    {
        if (!Guid.TryParse(session.ClientReferenceId, out var id))
        {
            return NothingToDo;
        }

        return session switch
        {
            { PaymentStatus: "paid" } => new PaymentNotice(id, PaymentResult.Succeeded, null, new Application.Charge(session.AmountTotal ?? 0, session.Currency.ToUpperInvariant())),
            { Status: "expired" } => new PaymentNotice(id, PaymentResult.Failed, PaymentFailure.NotPaid, null),
            _ => new PaymentNotice(id, PaymentResult.Processing, null, null),
        };
    }

    private async Task<Session> AskAsync(Func<SessionService, Task<Session>> ask)
    {
        var client = new StripeClient(_key, httpClient: new SystemNetHttpClient(_http.CreateClient(HttpClientName), maxNetworkRetries: 1, enableTelemetry: false));
        try
        {
            return await ask(new SessionService(client));
        }
        catch (Exception e) when (e is StripeException or HttpRequestException or TaskCanceledException { InnerException: TimeoutException })
        {
            throw new PaymentProviderException($"Stripe: {e.Message}", e);
        }
    }

    [GeneratedRegex("^(sk|rk[a-z]*)_test_[A-Za-z0-9_]+$")]
    private static partial Regex TestKey();

    [GeneratedRegex("^cs_test_[A-Za-z0-9]{1,200}$")]
    private static partial Regex TestSession();
}
