using System.Text.Json.Nodes;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;
using SensePath.Billing.Infrastructure.Payments;

namespace SensePath.Billing.IntegrationTests;

public sealed class StripeProviderTests : IDisposable
{
    private static readonly Payment Payment = Payment.Subscription(Guid.NewGuid(), Guid.NewGuid(), 2, BillingSettings.Default, 0, DateTimeOffset.UtcNow);

    private readonly FakeStripe _stripe = new();
    private readonly ServiceProvider _services;

    public StripeProviderTests()
    {
        var services = new ServiceCollection();
        _stripe.Install(services);
        _services = services.BuildServiceProvider();
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public void Dispose() => _services.Dispose();

    private StripeProvider Provider(string? key = FakeStripe.SecretKey, string? webhookSecret = FakeStripe.WebhookSecret) => new(
        _services.GetRequiredService<IHttpClientFactory>(),
        Options.Create(new PaymentOptions { StripeSecretKey = key, StripeWebhookSecret = webhookSecret, ResultUrl = "https://sensepath.test/billing" }),
        TimeProvider.System);

    private static ProviderCallback Callback(JsonObject body, string? secret = null, DateTimeOffset? at = null)
    {
        var text = body.ToJsonString();
        return new ProviderCallback(new Dictionary<string, string>(), text, new Dictionary<string, string> { ["Stripe-Signature"] = FakeStripe.Sign(text, secret ?? FakeStripe.WebhookSecret, at) });
    }

    private async Task<JsonObject> PaidSessionAsync()
    {
        await Provider().CheckoutAsync(Payment, "SensePath subscription", Ct);
        return _stripe.Pay("cs_test_1");
    }

    [Fact]
    public async Task Checkout_opens_a_page_for_one_card_payment_and_sends_the_browser_there()
    {
        var form = await Provider().CheckoutAsync(Payment, "SensePath subscription, 2 month(s)", Ct);

        form.Url.ShouldBe("https://checkout.stripe.com/c/pay/cs_test_1#open");
        form.Fields.ShouldBeEmpty("Stripe's page is a link, not a form");
        form.Reference.ShouldBe("cs_test_1");
        _stripe.IdempotencyKey.ShouldBe(Payment.Id.ToString());
        _stripe.Asked.ShouldBe(
            new Dictionary<string, string>
            {
                ["mode"] = "payment",
                ["client_reference_id"] = Payment.Id.ToString(),
                ["payment_intent_data[metadata][payment_id]"] = Payment.Id.ToString(),
                ["line_items[0][quantity]"] = "1",
                ["line_items[0][price_data][currency]"] = "usd",
                ["line_items[0][price_data][unit_amount]"] = "1000",
                ["line_items[0][price_data][product_data][name]"] = "SensePath subscription, 2 month(s)",
                ["allowed_payment_method_types[0]"] = "card",
                ["adaptive_pricing[enabled]"] = "false",
                ["success_url"] = "https://sensepath.test/billing?session_id={CHECKOUT_SESSION_ID}",
                ["cancel_url"] = $"https://sensepath.test/billing?paid=cancelled&payment={Payment.Id}",
            },
            ignoreOrder: true);
    }

    [Fact]
    public async Task No_answer_from_stripe_is_told_apart_from_our_own_mistakes()
    {
        _stripe.Broken = () => Task.CompletedTask;

        await Should.ThrowAsync<PaymentProviderException>(() => Provider().CheckoutAsync(Payment, "x", Ct));
        await Should.ThrowAsync<PaymentProviderException>(() => Provider().FindAsync("cs_test_1", Ct));
    }

    [Fact]
    public async Task A_paid_session_is_found_with_its_amount()
    {
        await Provider().CheckoutAsync(Payment, "x", Ct);
        (await Provider().FindAsync("cs_test_1", Ct)).ShouldBe(new PaymentNotice(Payment.Id, PaymentResult.Processing, null, null));

        _stripe.Pay("cs_test_1");

        (await Provider().FindAsync("cs_test_1", Ct)).ShouldBe(new PaymentNotice(Payment.Id, PaymentResult.Succeeded, null, new Charge(1000, "USD")));
    }

    [Theory]
    [InlineData("cs_test_404")]
    [InlineData("cs_live_1")]
    [InlineData("../customers/cus_1")]
    [InlineData("")]
    public async Task Any_other_reference_is_unknown(string reference) => (await Provider().FindAsync(reference, Ct)).ShouldBeNull();

    [Fact]
    public async Task Signed_events_tell_what_happened()
    {
        var paid = await PaidSessionAsync();
        Provider().Read(Callback(FakeStripe.Event("checkout.session.completed", paid)))
            .ShouldBe(new PaymentNotice(Payment.Id, PaymentResult.Succeeded, null, new Charge(1000, "USD")));

        paid["status"] = "expired";
        paid["payment_status"] = "unpaid";
        Provider().Read(Callback(FakeStripe.Event("checkout.session.expired", paid))).ShouldNotBeNull().Result.ShouldBe(PaymentResult.Failed);
    }

    [Fact]
    public async Task A_page_is_closed_unless_somebody_has_paid_on_it()
    {
        await Provider().CheckoutAsync(Payment, "x", Ct);
        (await Provider().CloseAsync("cs_test_1", Ct)).ShouldNotBeNull().Result.ShouldBe(PaymentResult.Failed);
        (await Provider().CloseAsync("cs_test_1", Ct)).ShouldNotBeNull().Result.ShouldBe(PaymentResult.Failed, "closed twice");

        await Provider().CheckoutAsync(Payment, "x", Ct);
        _stripe.Pay("cs_test_2");
        (await Provider().CloseAsync("cs_test_2", Ct)).ShouldNotBeNull().Result.ShouldBe(PaymentResult.Succeeded);

        (await Provider().CloseAsync("../customers/cus_1", Ct)).ShouldBeNull();
        _stripe.Broken = () => Task.CompletedTask;
        await Should.ThrowAsync<PaymentProviderException>(() => Provider().CloseAsync("cs_test_1", Ct));
    }

    [Theory]
    [InlineData(1000, true, PaymentResult.Refunded)]
    [InlineData(300, false, PaymentResult.PartlyRefunded)]
    public void Only_the_whole_sum_given_back_is_a_refund(long cents, bool whole, PaymentResult result)
    {
        var charge = new JsonObject
        {
            ["id"] = "ch_1",
            ["object"] = "charge",
            ["amount_refunded"] = cents,
            ["currency"] = "usd",
            ["refunded"] = whole,
            ["metadata"] = new JsonObject { ["payment_id"] = Payment.Id.ToString() },
        };

        var notice = Provider().Read(Callback(FakeStripe.Event("charge.refunded", charge))).ShouldNotBeNull();

        (notice.PaymentId, notice.Result).ShouldBe((Payment.Id, result));
        notice.Charged.ShouldBe(whole ? null : new Charge(300, "USD"));
    }

    [Fact]
    public void Events_about_other_things_are_accepted_so_that_stripe_does_not_repeat_them()
    {
        var customer = new JsonObject { ["id"] = "cus_1", ["object"] = "customer" };
        var foreign = new JsonObject { ["id"] = "cs_test_9", ["object"] = "checkout.session", ["status"] = "complete", ["payment_status"] = "paid" };

        Provider().Read(Callback(FakeStripe.Event("customer.created", customer))).ShouldNotBeNull().Result.ShouldBe(PaymentResult.Processing);
        Provider().Read(Callback(FakeStripe.Event("checkout.session.completed", foreign))).ShouldNotBeNull().Result.ShouldBe(PaymentResult.Processing);
    }

    [Fact]
    public async Task Forged_old_or_broken_events_are_refused()
    {
        var paid = FakeStripe.Event("checkout.session.completed", await PaidSessionAsync());

        Provider().Read(Callback(paid, secret: "whsec_other")).ShouldBeNull();
        Provider().Read(Callback(paid, at: DateTimeOffset.UtcNow.AddMinutes(-10))).ShouldBeNull("someone recorded it and sends it again");
        Provider().Read(new ProviderCallback(new Dictionary<string, string>(), paid.ToJsonString(), new Dictionary<string, string>())).ShouldBeNull();
        var garbage = new Dictionary<string, string> { ["Stripe-Signature"] = FakeStripe.Sign("{") };
        Provider().Read(new ProviderCallback(new Dictionary<string, string>(), "{", garbage)).ShouldBeNull();
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public async Task Without_a_webhook_secret_no_event_is_believed(string? secret)
    {
        var paid = FakeStripe.Event("checkout.session.completed", await PaidSessionAsync());

        Provider(webhookSecret: secret).Read(Callback(paid, secret: string.Empty)).ShouldBeNull("anyone can sign with an empty secret");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("sk_live_123")]
    [InlineData("pk_test_123")]
    public void Only_a_secret_test_key_is_accepted(string? key) =>
        Should.Throw<InvalidOperationException>(() => Provider(key)).Message.ShouldContain("Payments:StripeSecretKey");

    [Theory]
    [InlineData("sk_test_123")]
    [InlineData("rk_test_123")]
    [InlineData("rkcs_test_123")] // from "stripe sandbox create"
    public void Every_kind_of_test_key_is_accepted(string key) => Should.NotThrow(() => Provider(key));
}
