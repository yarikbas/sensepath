namespace SensePath.Billing.Infrastructure.Payments;

public sealed class PaymentOptions
{
    public const string SectionName = "Payments";

    /// <summary>"Fake" (no money moves, the payer chooses the result on a test page), "Stripe" (test mode only) or "LiqPay".</summary>
    public string Provider { get; set; } = "Fake";

    /// <summary>Where the provider sends the browser back after paying (the web billing page).</summary>
    public string ResultUrl { get; set; } = "http://localhost:8080/billing";

    /// <summary>Where the provider posts the result (public address of <c>/api/billing/payments/callback</c>).</summary>
    public string CallbackUrl { get; set; } = "http://localhost:8080/api/billing/payments/callback";

    /// <summary>The fake provider's page in the web app that lets a tester choose the result.</summary>
    public string FakeCheckoutUrl { get; set; } = "/billing/test-payment";

    /// <summary>A secret key of a Stripe sandbox (<c>sk_test_…</c>). Keys that move real money are refused.</summary>
    public string? StripeSecretKey { get; set; }

    /// <summary>
    /// Signs Stripe's callbacks (<c>whsec_…</c>). Without it they are all refused, and a payment counts when the payer
    /// comes back from Stripe's page; refunds and people who closed the tab need the callback.
    /// </summary>
    public string? StripeWebhookSecret { get; set; }

    public string? LiqPayPublicKey { get; set; }

    public string? LiqPayPrivateKey { get; set; }

    /// <summary>LiqPay sandbox: no money moves. On by default until real keys are deliberately configured.</summary>
    public bool LiqPaySandbox { get; set; } = true;
}
