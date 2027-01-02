using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Billing.Api.Endpoints;
using SensePath.Billing.Domain;
using SensePath.Billing.Infrastructure.Persistence;

namespace SensePath.Billing.IntegrationTests;

/// <summary>The service with the Stripe provider switched on, against a stand-in for Stripe's servers.</summary>
public sealed class StripeApiTests : IAsyncDisposable
{
    private readonly BillingApiFactory _factory;
    private readonly FakeStripe _stripe = new();
    private readonly WebApplicationFactory<Program> _app;

    public StripeApiTests(BillingApiFactory factory)
    {
        _factory = factory;
        _app = factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("Payments:Provider", "Stripe");
            b.UseSetting("Payments:StripeSecretKey", FakeStripe.SecretKey);
            b.UseSetting("Payments:StripeWebhookSecret", FakeStripe.WebhookSecret);
            b.ConfigureTestServices(_stripe.Install);
        });
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public ValueTask DisposeAsync() => _app.DisposeAsync();

    private HttpClient ClientFor(Guid userId)
    {
        var client = _app.CreateClient();
        client.DefaultRequestHeaders.Authorization = _factory.CreateClientFor(userId).DefaultRequestHeaders.Authorization;
        return client;
    }

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<T>(Ct))!;
    }

    private static async Task<CheckoutResponse> SubscribeAsync(HttpClient client, bool useCredits = false) =>
        await ReadAsync<CheckoutResponse>(await client.PostAsJsonAsync("/subscription", new SubscribeRequest(1, useCredits), Ct));

    private static async Task<AccountResponse> AccountAsync(HttpClient client) => await ReadAsync<AccountResponse>(await client.GetAsync("/account", Ct));

    private static Task<HttpResponseMessage> ConfirmAsync(HttpClient client, string session) =>
        client.PostAsJsonAsync("/payments/confirm", new ConfirmPaymentRequest(session), Ct);

    private async Task<HttpStatusCode> StripeSaysAsync(string type, JsonObject about, string? signature = null)
    {
        var body = FakeStripe.Event(type, about).ToJsonString();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/payments/callback") { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        request.Headers.Add("Stripe-Signature", signature ?? FakeStripe.Sign(body));
        return (await _app.CreateClient().SendAsync(request, Ct)).StatusCode;
    }

    private async Task EarnAsync(Guid userId, long cents)
    {
        await using var scope = _app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BillingDb>();
        await db.Accounts.Where(a => a.UserId == userId).ExecuteUpdateAsync(a => a.SetProperty(x => x.CreditCents, x => x.CreditCents + cents), Ct);
    }

    private async Task<(Guid Id, HttpClient Client)> ContributorAsync(long cents)
    {
        var id = Guid.NewGuid();
        var client = ClientFor(id);
        await AccountAsync(client);
        await EarnAsync(id, cents);
        return (id, client);
    }

    [Fact]
    public async Task Coming_back_from_stripe_starts_the_subscription_at_once()
    {
        var me = ClientFor(Guid.NewGuid());
        var checkout = await SubscribeAsync(me);
        checkout.Checkout.ShouldNotBeNull().Url.ShouldStartWith("https://checkout.stripe.com/");
        (await ReadAsync<PaymentResponse>(await ConfirmAsync(me, "cs_test_1"))).Status.ShouldBe("pending", "nobody has typed a card yet");
        (await AccountAsync(me)).PaidUntil.ShouldBeNull();

        var paid = _stripe.Pay("cs_test_1");

        (await ReadAsync<PaymentResponse>(await ConfirmAsync(me, "cs_test_1"))).Status.ShouldBe("succeeded");
        (await StripeSaysAsync("checkout.session.completed", paid)).ShouldBe(HttpStatusCode.OK, "the same news from Stripe itself");
        var account = await AccountAsync(me);
        account.PaidUntil.ShouldNotBeNull().ShouldBe(account.TrialEndsAt.AddMonths(1), TimeSpan.FromSeconds(1));
    }

    [Fact]
    public async Task Someone_who_closed_the_tab_after_paying_still_gets_the_subscription()
    {
        var me = ClientFor(Guid.NewGuid());
        await SubscribeAsync(me);

        (await StripeSaysAsync("checkout.session.completed", _stripe.Pay("cs_test_1"))).ShouldBe(HttpStatusCode.OK);

        (await AccountAsync(me)).PaidUntil.ShouldNotBeNull();
    }

    [Fact]
    public async Task A_forged_event_changes_nothing()
    {
        var me = ClientFor(Guid.NewGuid());
        await SubscribeAsync(me);
        var paid = _stripe.Pay("cs_test_1");

        (await StripeSaysAsync("checkout.session.completed", paid, FakeStripe.Sign("another body"))).ShouldBe(HttpStatusCode.BadRequest);

        (await AccountAsync(me)).PaidUntil.ShouldBeNull();
    }

    [Fact]
    public async Task Only_the_payer_can_ask_about_a_payment()
    {
        await SubscribeAsync(ClientFor(Guid.NewGuid()));

        (await ConfirmAsync(ClientFor(Guid.NewGuid()), "cs_test_1")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await ConfirmAsync(_app.CreateClient(), "cs_test_1")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await ConfirmAsync(ClientFor(Guid.NewGuid()), "cs_test_77")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await ConfirmAsync(_factory.CreateClientFor(), "cs_test_1")).StatusCode.ShouldBe(HttpStatusCode.NotFound, "without Stripe there is nothing to ask");
    }

    [Fact]
    public async Task When_stripe_does_not_answer_the_discount_comes_back_at_once()
    {
        var (id, me) = await ContributorAsync(300);
        _stripe.Broken = () =>
        {
            _stripe.Broken = () => Task.CompletedTask; // the second try fails as well
            return EarnAsync(id, 7); // a review is approved while we wait
        };

        var answer = await me.PostAsJsonAsync("/subscription", new SubscribeRequest(1, UseCredits: true), Ct);

        answer.StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
        (await answer.Content.ReadFromJsonAsync<JsonObject>(Ct))!["code"]!.GetValue<string>().ShouldBe("PaymentProviderUnavailable");
        (await AccountAsync(me)).CreditCents.ShouldBe(307);
        (await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct))).Single().Status.ShouldBe("failed");
    }

    [Fact]
    public async Task A_discount_never_leaves_less_than_stripe_can_charge()
    {
        var (_, me) = await ContributorAsync(480);

        var payment = (await SubscribeAsync(me, useCredits: true)).Payment;

        payment.AmountCents.ShouldBe(50);
        payment.CreditCents.ShouldBe(450);
        (await AccountAsync(me)).CreditCents.ShouldBe(30);
    }

    [Fact]
    public async Task A_page_left_open_for_a_day_returns_the_discount()
    {
        var (_, me) = await ContributorAsync(100);
        await SubscribeAsync(me, useCredits: true);
        var session = _stripe.Session("cs_test_1");
        session["status"] = "expired";

        (await StripeSaysAsync("checkout.session.expired", session)).ShouldBe(HttpStatusCode.OK);

        (await AccountAsync(me)).CreditCents.ShouldBe(100);
    }

    [Fact]
    public async Task Going_back_from_stripe_closes_the_page_and_a_payment_made_a_moment_ago_counts()
    {
        var (_, me) = await ContributorAsync(100);
        Task<HttpResponseMessage> CancelAsync(Guid id) => me.PostAsync($"/payments/{id}/cancel", null, Ct);

        var first = (await SubscribeAsync(me, useCredits: true)).Payment.Id;
        (await ReadAsync<PaymentResponse>(await CancelAsync(first))).Status.ShouldBe("failed");
        _stripe.Session("cs_test_1")["status"]!.GetValue<string>().ShouldBe("expired");
        (await AccountAsync(me)).CreditCents.ShouldBe(100);

        var second = (await SubscribeAsync(me, useCredits: true)).Payment.Id;
        _stripe.Pay("cs_test_2");
        (await ReadAsync<PaymentResponse>(await CancelAsync(second))).Status.ShouldBe("succeeded");
        (await AccountAsync(me)).CreditCents.ShouldBe(0);
    }

    [Fact]
    public async Task Somebody_who_paid_and_closed_the_tab_does_not_lose_the_payment_after_a_day()
    {
        var me = ClientFor(Guid.NewGuid());
        var id = (await SubscribeAsync(me)).Payment.Id;
        _stripe.Pay("cs_test_1"); // at home nobody tells us
        await using (var scope = _app.Services.CreateAsyncScope())
        {
            var dayAgo = DateTimeOffset.UtcNow.AddHours(-25);
            await scope.ServiceProvider.GetRequiredService<BillingDb>().Payments.Where(p => p.Id == id)
                .ExecuteUpdateAsync(p => p.SetProperty(x => x.CreatedAt, dayAgo), Ct);
        }

        _stripe.Broken = () => Task.CompletedTask;
        (await AccountAsync(me)).PaidUntil.ShouldBeNull("Stripe does not answer: it is not known yet");
        _stripe.Broken = null;

        (await AccountAsync(me)).PaidUntil.ShouldNotBeNull();
    }

    [Fact]
    public async Task The_site_can_tell_who_takes_the_money_and_the_smallest_sum()
    {
        var prices = await ReadAsync<PricesResponse>(await _app.CreateClient().GetAsync("/prices", Ct));
        prices.Provider.ShouldBe("Stripe");
        prices.MinimumCents.ShouldBe(50);

        (await ReadAsync<PricesResponse>(await _factory.CreateClient().GetAsync("/prices", Ct))).Provider.ShouldBe("Fake");
    }

    [Fact]
    public async Task A_price_stripe_would_refuse_cannot_be_set()
    {
        var admin = _app.CreateClient();
        admin.DefaultRequestHeaders.Authorization = _factory.CreateClientFor(null, "admin").DefaultRequestHeaders.Authorization;

        var response = await admin.PutAsJsonAsync("/admin/prices", new ChangePricesRequest(49, 30), TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken)).ShouldContain("PriceBelowMinimum");
    }
}
