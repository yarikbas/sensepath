using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;
using SensePath.Billing.Infrastructure.Payments;

namespace SensePath.Billing.IntegrationTests;

public sealed class LiqPayProviderTests
{
    private static readonly LiqPayProvider Provider = new(Options.Create(new PaymentOptions
    {
        LiqPayPublicKey = "sandbox_public",
        LiqPayPrivateKey = "sandbox_private",
        CallbackUrl = "https://sensepath.test/api/billing/payments/callback",
        ResultUrl = "https://sensepath.test/billing",
    }));

    private static readonly Payment Payment = Payment.Subscription(Guid.NewGuid(), Guid.NewGuid(), 2, BillingSettings.Default, 0, DateTimeOffset.UtcNow);

    private static Dictionary<string, string> Callback(string status, JsonNode? amount = null, string? currency = null)
    {
        var body = new JsonObject { ["order_id"] = Payment.Id.ToString(), ["status"] = status, ["amount"] = amount, ["currency"] = currency };
        var data = Convert.ToBase64String(Encoding.UTF8.GetBytes(body.ToJsonString()));
        return new() { ["data"] = data, ["signature"] = Provider.Sign(data) };
    }

    private static PaymentNotice? Read(Dictionary<string, string> form) =>
        Provider.Read(new ProviderCallback(form, string.Empty, new Dictionary<string, string>()));

    [Fact]
    public async Task Checkout_posts_signed_sandbox_data_to_liqpay()
    {
        var form = await Provider.CheckoutAsync(Payment, "SensePath subscription", TestContext.Current.CancellationToken);

        form.Url.ShouldBe(LiqPayProvider.CheckoutUrl);
        form.Fields["signature"].ShouldBe(Provider.Sign(form.Fields["data"]));
        var data = JsonNode.Parse(Convert.FromBase64String(form.Fields["data"]))!;
        data["amount"]!.GetValue<string>().ShouldBe("10.00");
        data["currency"]!.GetValue<string>().ShouldBe("USD");
        data["order_id"]!.GetValue<string>().ShouldBe(Payment.Id.ToString());
        data["sandbox"]!.GetValue<int>().ShouldBe(1);
        data["server_url"]!.GetValue<string>().ShouldEndWith("/payments/callback");
    }

    [Theory]
    [InlineData("success", PaymentResult.Succeeded)]
    [InlineData("sandbox", PaymentResult.Succeeded)]
    [InlineData("failure", PaymentResult.Failed)]
    [InlineData("reversed", PaymentResult.Refunded)]
    [InlineData("processing", PaymentResult.Processing)]
    public void A_signed_callback_is_read(string status, PaymentResult result)
    {
        var notice = Read(Callback(status)).ShouldNotBeNull();
        notice.PaymentId.ShouldBe(Payment.Id);
        notice.Result.ShouldBe(result);
    }

    [Fact]
    public void A_callback_tells_how_much_was_paid()
    {
        Read(Callback("success", 10.0, "USD"))!.Charged.ShouldBe(new Charge(1000, "USD"));
        Read(Callback("success", 9.99, "UAH"))!.Charged.ShouldBe(new Charge(999, "UAH"));
        Read(Callback("success", "10.00", "USD"))!.Charged.ShouldBe(new Charge(1000, "USD"));
        Read(Callback("success"))!.Charged.ShouldBe(new Charge(0, string.Empty), "a success without an amount never matches a payment");
    }

    [Fact]
    public void A_forged_or_broken_callback_is_ignored()
    {
        var forged = Callback("success");
        forged["signature"] = Provider.Sign("something else");
        Read(forged).ShouldBeNull();
        Read(new Dictionary<string, string> { ["data"] = "%%%", ["signature"] = Provider.Sign("%%%") }).ShouldBeNull();
        Read(new Dictionary<string, string>()).ShouldBeNull();
    }
}
