namespace SensePath.Billing.Infrastructure.Payments;

public sealed class PaymentOptions
{
    public const string SectionName = "Payments";

    /// <summary>"Fake" (local cluster and tests: anyone can report a result, never use in production) or "LiqPay".</summary>
    public string Provider { get; set; } = "Fake";

    /// <summary>Where the provider sends the browser back after paying (the web billing page).</summary>
    public string ResultUrl { get; set; } = "http://localhost:8080/billing";

    /// <summary>Where the provider posts the result (public address of <c>/api/billing/payments/callback</c>).</summary>
    public string CallbackUrl { get; set; } = "http://localhost:8080/api/billing/payments/callback";

    /// <summary>The fake provider's page in the web app that lets a tester choose the result.</summary>
    public string FakeCheckoutUrl { get; set; } = "/billing/test-payment";

    public string? LiqPayPublicKey { get; set; }

    public string? LiqPayPrivateKey { get; set; }

    /// <summary>LiqPay sandbox: no money moves. On by default until real keys are deliberately configured.</summary>
    public bool LiqPaySandbox { get; set; } = true;
}
