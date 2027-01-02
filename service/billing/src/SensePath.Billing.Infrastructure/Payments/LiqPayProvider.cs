using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;

namespace SensePath.Billing.Infrastructure.Payments;

/// <summary>
/// LiqPay checkout (API v3): the browser posts <c>data</c> (base64 JSON) and <c>signature</c>
/// (base64 SHA-1 of private key + data + private key) to LiqPay; LiqPay posts the same pair back
/// to our callback with the result. Sandbox mode by default.
/// </summary>
internal sealed class LiqPayProvider(IOptions<PaymentOptions> options) : IPaymentProvider
{
    public const string CheckoutUrl = "https://www.liqpay.ua/api/3/checkout";

    private const string Refunded = "reversed";

    private static readonly HashSet<string> Succeeded = new(StringComparer.Ordinal) { "success", "sandbox" };
    private static readonly HashSet<string> FailedStatuses = new(StringComparer.Ordinal) { "failure", "error" };

    public string Name => "LiqPay";

    public bool PayerReports => false;

    public long MinimumCents => 0;

    private PaymentOptions Options => options.Value;

    public Task<CheckoutForm> CheckoutAsync(Payment payment, string description, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(payment);
        var request = new JsonObject
        {
            ["version"] = 3,
            ["public_key"] = Options.LiqPayPublicKey ?? throw new InvalidOperationException("Payments:LiqPayPublicKey is required."),
            ["action"] = "pay",
            ["amount"] = Money.Write(payment.AmountCents),
            ["currency"] = payment.Currency,
            ["description"] = description,
            ["order_id"] = payment.Id.ToString(),
            ["result_url"] = Options.ResultUrl,
            ["server_url"] = Options.CallbackUrl,
        };
        if (Options.LiqPaySandbox)
        {
            request["sandbox"] = 1;
        }

        var data = Convert.ToBase64String(Encoding.UTF8.GetBytes(request.ToJsonString()));
        return Task.FromResult(new CheckoutForm(CheckoutUrl, new Dictionary<string, string> { ["data"] = data, ["signature"] = Sign(data) }));
    }

    public Task<PaymentNotice?> FindAsync(string reference, CancellationToken cancellationToken) => Task.FromResult<PaymentNotice?>(null);

    /// <summary>A form that was posted cannot be taken back; if somebody still pays, the payment counts.</summary>
    public Task<PaymentNotice?> CloseAsync(string reference, CancellationToken cancellationToken) => Task.FromResult<PaymentNotice?>(null);

    public PaymentNotice? Read(ProviderCallback callback)
    {
        ArgumentNullException.ThrowIfNull(callback);
        var form = callback.Form;
        if (!form.TryGetValue("data", out var data) || !form.TryGetValue("signature", out var signature))
        {
            return null;
        }

        // Constant-time comparison: the signature is a secret-derived value.
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(data)), Encoding.ASCII.GetBytes(signature)))
        {
            return null;
        }

        JsonNode? body;
        try
        {
            body = JsonNode.Parse(Convert.FromBase64String(data));
        }
        catch (Exception e) when (e is FormatException or JsonException)
        {
            return null;
        }

        if (!Guid.TryParse(body?["order_id"]?.GetValue<string>(), out var id))
        {
            return null;
        }

        var status = body?["status"]?.GetValue<string>() ?? string.Empty;
        var result = Succeeded.Contains(status) ? PaymentResult.Succeeded
            : FailedStatuses.Contains(status) ? PaymentResult.Failed
            : status == Refunded ? PaymentResult.Refunded
            : PaymentResult.Processing;
        return new PaymentNotice(
            id,
            result,
            result == PaymentResult.Failed ? PaymentFailure.Declined : null, // LiqPay's own words are in its cabinet
            Money.Read(body?["amount"]?.ToString(), body?["currency"]?.ToString()));
    }

    internal string Sign(string data)
    {
        var key = Options.LiqPayPrivateKey ?? throw new InvalidOperationException("Payments:LiqPayPrivateKey is required.");
        // SHA-1 is what LiqPay's API v3 specifies for this signature; it is not our choice.
#pragma warning disable CA5350
        return Convert.ToBase64String(SHA1.HashData(Encoding.UTF8.GetBytes(key + data + key)));
#pragma warning restore CA5350
    }
}
