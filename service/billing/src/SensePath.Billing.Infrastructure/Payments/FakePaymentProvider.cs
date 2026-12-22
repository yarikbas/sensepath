using Microsoft.Extensions.Options;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;

namespace SensePath.Billing.Infrastructure.Payments;

/// <summary>
/// A provider with no money and no signature: the web app's test page posts the result back itself.
/// Only for the local cluster, the smoke test and integration tests.
/// </summary>
internal sealed class FakePaymentProvider(IOptions<PaymentOptions> options) : IPaymentProvider
{
    public string Name => "Fake";

    public CheckoutForm Checkout(Payment payment, string description) => new(
        options.Value.FakeCheckoutUrl,
        new Dictionary<string, string>
        {
            ["order_id"] = payment.Id.ToString(),
            ["amount"] = Money.Write(payment.AmountCents),
            ["currency"] = payment.Currency,
            ["description"] = description,
        });

    public PaymentNotice? Read(IReadOnlyDictionary<string, string> form)
    {
        if (!form.TryGetValue("order_id", out var order) || !Guid.TryParse(order, out var id) || !form.TryGetValue("status", out var status))
        {
            return null;
        }

        return status switch
        {
            "success" => new PaymentNotice(id, PaymentResult.Succeeded, null, Charged(form)),
            "failure" => new PaymentNotice(id, PaymentResult.Failed, "declined in the test payment page", null),
            "reversed" => new PaymentNotice(id, PaymentResult.Refunded, null, null),
            _ => null,
        };
    }

    /// <summary>The test page does not send the amount back; tests of the amount check do.</summary>
    private static Charge? Charged(IReadOnlyDictionary<string, string> form) =>
        form.TryGetValue("amount", out var amount) ? Money.Read(amount, form.GetValueOrDefault("currency")) : null;
}
