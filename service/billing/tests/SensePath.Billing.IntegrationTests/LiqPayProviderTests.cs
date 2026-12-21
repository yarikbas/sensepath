using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;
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

    private static Dictionary<string, string> Callback(string status)
    {
        var data = Convert.ToBase64String(Encoding.UTF8.GetBytes(new JsonObject { ["order_id"] = Payment.Id.ToString(), ["status"] = status }.ToJsonString()));
        return new() { ["data"] = data, ["signature"] = Provider.Sign(data) };
    }

    [Fact]
    public void Checkout_posts_signed_sandbox_data_to_liqpay()
    {
        var form = Provider.Checkout(Payment, "SensePath subscription");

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
    [InlineData("success", true)]
    [InlineData("sandbox", true)]
    [InlineData("failure", false)]
    [InlineData("processing", null)]
    public void A_signed_callback_is_read(string status, bool? succeeded)
    {
        var notice = Provider.Read(Callback(status)).ShouldNotBeNull();
        notice.PaymentId.ShouldBe(Payment.Id);
        notice.Succeeded.ShouldBe(succeeded);
    }

    [Fact]
    public void A_forged_or_broken_callback_is_ignored()
    {
        var forged = Callback("success");
        forged["signature"] = Provider.Sign("something else");
        Provider.Read(forged).ShouldBeNull();
        Provider.Read(new Dictionary<string, string> { ["data"] = "%%%", ["signature"] = Provider.Sign("%%%") }).ShouldBeNull();
        Provider.Read(new Dictionary<string, string>()).ShouldBeNull();
    }
}
