using Microsoft.Extensions.Options;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;

namespace SensePath.Billing.Infrastructure.Payments;

/// <summary>
/// A stand-in for a bank: no money moves, and the payer chooses the result on the web app's test page.
/// Whoever is signed in can give themselves a subscription, so never use it where people pay for real.
/// </summary>
internal sealed class FakePaymentProvider(IOptions<PaymentOptions> options) : IPaymentProvider
{
    public string Name => "Fake";

    public bool PayerReports => true;

    public long MinimumCents => 0;

    public Task<CheckoutForm> CheckoutAsync(Payment payment, string description, CancellationToken cancellationToken) => Task.FromResult(new CheckoutForm(
        options.Value.FakeCheckoutUrl,
        new Dictionary<string, string>
        {
            ["order_id"] = payment.Id.ToString(),
            ["amount"] = Money.Write(payment.AmountCents),
            ["currency"] = payment.Currency,
            ["description"] = description,
        }));

    public Task<PaymentNotice?> FindAsync(string reference, CancellationToken cancellationToken) => Task.FromResult<PaymentNotice?>(null);

    public Task<PaymentNotice?> CloseAsync(string reference, CancellationToken cancellationToken) => Task.FromResult<PaymentNotice?>(null);

    public PaymentNotice? Read(ProviderCallback callback)
    {
        var form = callback.Form;
        if (!form.TryGetValue("order_id", out var order) || !Guid.TryParse(order, out var id) || !form.TryGetValue("status", out var status))
        {
            return null;
        }

        return status switch
        {
            "success" => new PaymentNotice(id, PaymentResult.Succeeded, null, Charged(form)),
            "failure" => new PaymentNotice(id, PaymentResult.Failed, PaymentFailure.Declined, null),
            "reversed" => new PaymentNotice(id, PaymentResult.Refunded, null, null),
            "partly-reversed" => new PaymentNotice(id, PaymentResult.PartlyRefunded, null, Charged(form)),
            _ => null,
        };
    }

    /// <summary>The test page does not send the amount back; tests of the amount check do.</summary>
    private static Charge? Charged(IReadOnlyDictionary<string, string> form) =>
        form.TryGetValue("amount", out var amount) ? Money.Read(amount, form.GetValueOrDefault("currency")) : null;
}
