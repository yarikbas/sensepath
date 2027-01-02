using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Grpc.Net.Client;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Billing.Api.Endpoints;
using SensePath.Billing.Application;
using SensePath.Billing.Infrastructure.Persistence;
using SensePath.Contracts.Billing.V1;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;
using SensePath.ServiceDefaults;

namespace SensePath.Billing.IntegrationTests;

// One at a time: the books they count are of the whole database.
[Collection("books")]
public sealed class BillingApiTests(BillingApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<T>(Json, Ct))!;
    }

    private async Task DeliverAsync(IMessage payload, Guid aggregateId)
    {
        var envelope = new EventEnvelope
        {
            EventId = Guid.NewGuid().ToString(),
            EventType = payload.Descriptor.FullName,
            AggregateId = aggregateId.ToString(),
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(payload),
        }.ToByteArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var processor = new InboxProcessor<BillingDb>(
            scope.ServiceProvider.GetRequiredService<BillingDb>(),
            scope.ServiceProvider,
            scope.ServiceProvider.GetRequiredService<EventHandlerRegistry>(),
            "billing",
            TimeProvider.System);
        (await processor.ProcessAsync(envelope, Ct)).ShouldBe(InboxResult.Handled);
    }

    private Task RegisteredAsync(Guid userId, string email) =>
        DeliverAsync(new UserRegistered { UserId = userId.ToString(), Email = email, RegisteredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, userId);

    private static async Task<HttpResponseMessage> CallbackAsync(HttpClient sender, Guid paymentId, string status, string? amount = null, string? currency = null)
    {
        var form = new Dictionary<string, string> { ["order_id"] = paymentId.ToString(), ["status"] = status };
        if (amount is not null)
        {
            form["amount"] = amount;
            form["currency"] = currency ?? "USD";
        }

        return await sender.PostAsync("/payments/callback", new FormUrlEncodedContent(form), Ct);
    }

    private static Task<HttpResponseMessage> SubscribeAsync(HttpClient client, bool useCredits, string? beneficiary = null) =>
        client.PostAsJsonAsync("/subscription", new SubscribeRequest(1, useCredits, beneficiary), Ct);

    private static async Task<AccountResponse> AccountAsync(HttpClient client) =>
        await ReadAsync<AccountResponse>(await client.GetAsync("/account", Ct));

    /// <summary>A user with a discount of <paramref name="cents"/>, earned by labelled photos.</summary>
    private async Task<HttpClient> ContributorAsync(int cents)
    {
        var userId = Guid.NewGuid();
        await DatasetApprovedAsync(Guid.NewGuid(), userId, cents, Guid.NewGuid(), boxes: 1);
        return factory.CreateClientFor(userId);
    }

    private EntitlementsService.EntitlementsServiceClient Grpc() =>
        new(GrpcChannel.ForAddress(factory.Server.BaseAddress, new GrpcChannelOptions { HttpHandler = factory.Server.CreateHandler() }));

    [Fact]
    public async Task A_new_user_has_a_month_of_trial_and_sees_the_prices()
    {
        var userId = Guid.NewGuid();
        await RegisteredAsync(userId, "New@Example.com");

        var account = await ReadAsync<AccountResponse>(await factory.CreateClientFor(userId).GetAsync("/account", Ct));

        account.Status.ShouldBe("trial");
        account.TrialEndsAt.ShouldBeInRange(DateTimeOffset.UtcNow.AddDays(29), DateTimeOffset.UtcNow.AddDays(31));
        account.Prices.MonthlyCents.ShouldBe(500);
        account.Prices.Currency.ShouldBe("USD");
        (await ReadAsync<PricesResponse>(await factory.CreateClient().GetAsync("/prices", Ct))).TrialDays.ShouldBe(30);
    }

    [Fact]
    public async Task Paying_for_months_goes_through_the_provider_and_extends_the_subscription()
    {
        var userId = Guid.NewGuid();
        var me = factory.CreateClientFor(userId);
        var checkout = await ReadAsync<CheckoutResponse>(await me.PostAsJsonAsync("/subscription", new SubscribeRequest(2, false, null), Ct));
        checkout.Payment.Status.ShouldBe("pending");
        checkout.Payment.AmountCents.ShouldBe(1000);
        checkout.Checkout.ShouldNotBeNull().Fields["order_id"].ShouldBe(checkout.Payment.Id.ToString());

        (await CallbackAsync(me, checkout.Payment.Id, "success")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await CallbackAsync(me, checkout.Payment.Id, "success")).StatusCode.ShouldBe(HttpStatusCode.OK); // resent: applied once

        var account = await ReadAsync<AccountResponse>(await me.GetAsync("/account", Ct));
        account.PaidUntil.ShouldNotBeNull().ShouldBe(account.TrialEndsAt.AddMonths(2), TimeSpan.FromSeconds(1));
        var payments = await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct));
        payments.ShouldHaveSingleItem().Status.ShouldBe("succeeded");
    }

    [Fact]
    public async Task Only_the_payer_can_report_the_result_of_a_test_payment()
    {
        var friendId = Guid.NewGuid();
        await RegisteredAsync(friendId, $"friend-{friendId:N}@example.com");
        var friend = factory.CreateClientFor(friendId);
        var me = factory.CreateClientFor();
        var checkout = await ReadAsync<CheckoutResponse>(await SubscribeAsync(me, false, $"friend-{friendId:N}@example.com"));

        (await CallbackAsync(factory.CreateClient(), checkout.Payment.Id, "success")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await CallbackAsync(friend, checkout.Payment.Id, "success")).StatusCode.ShouldBe(HttpStatusCode.BadRequest, "the friend sees the payment, but did not pay");
        (await AccountAsync(friend)).PaidUntil.ShouldBeNull();

        (await CallbackAsync(me, checkout.Payment.Id, "success")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await AccountAsync(friend)).PaidUntil.ShouldNotBeNull();
    }

    [Fact]
    public async Task A_declined_payment_changes_nothing_and_forged_callbacks_are_refused()
    {
        var me = factory.CreateClientFor();
        var checkout = await ReadAsync<CheckoutResponse>(await me.PostAsJsonAsync("/subscription", new SubscribeRequest(3, false, null), Ct));
        checkout.Payment.AmountCents.ShouldBe(1_500);

        (await CallbackAsync(me, checkout.Payment.Id, "failure")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await CallbackAsync(me, Guid.NewGuid(), "success")).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var garbage = await me.PostAsync("/payments/callback", new FormUrlEncodedContent(new Dictionary<string, string> { ["x"] = "y" }), Ct);
        garbage.StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var account = await ReadAsync<AccountResponse>(await me.GetAsync("/account", Ct));
        account.PaidUntil.ShouldBeNull();
        (await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct))).Single().Status.ShouldBe("failed");
    }

    [Fact]
    public async Task One_discount_pays_once_however_many_requests_come_together()
    {
        var beneficiaries = Enumerable.Range(0, 8).Select(_ => Guid.NewGuid()).ToList();
        foreach (var id in beneficiaries)
        {
            await RegisteredAsync(id, $"friend-{id:N}@example.com");
        }

        var me = await ContributorAsync(500);
        var answers = await Task.WhenAll(beneficiaries.Select(id => SubscribeAsync(me, useCredits: true, $"friend-{id:N}@example.com")));

        answers.ShouldAllBe(a => a.IsSuccessStatusCode);
        var payments = await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct));
        payments.Count(p => p.Status == "succeeded").ShouldBe(1);
        payments.Sum(p => p.CreditCents).ShouldBe(500);
        (await AccountAsync(me)).CreditCents.ShouldBe(0);
    }

    [Fact]
    public async Task Notices_that_come_together_each_count_once()
    {
        var userId = Guid.NewGuid();
        await RegisteredAsync(userId, $"many-{userId:N}@example.com");
        var orders = new List<(HttpClient Payer, Guid Id)>();
        for (var i = 0; i < 4; i++)
        {
            var payer = factory.CreateClientFor();
            orders.Add((payer, (await ReadAsync<CheckoutResponse>(await SubscribeAsync(payer, false, $"many-{userId:N}@example.com"))).Payment.Id));
        }

        // Each notice twice, as providers do.
        var answers = await Task.WhenAll(orders.Concat(orders).Select(o => CallbackAsync(o.Payer, o.Id, "success")));

        answers.ShouldAllBe(a => a.StatusCode == HttpStatusCode.OK);
        var account = await AccountAsync(factory.CreateClientFor(userId));
        account.PaidUntil.ShouldNotBeNull().ShouldBe(account.TrialEndsAt.AddMonths(4), TimeSpan.FromSeconds(1));
    }

    [Fact]
    public async Task People_who_pay_for_each_other_at_once_do_not_block_each_other()
    {
        var (a, b) = (Guid.NewGuid(), Guid.NewGuid());
        await RegisteredAsync(a, $"a-{a:N}@example.com");
        await RegisteredAsync(b, $"b-{b:N}@example.com");

        var answers = await Task.WhenAll(Enumerable.Range(0, 10).Select(i => i % 2 == 0
            ? SubscribeAsync(factory.CreateClientFor(a), false, $"b-{b:N}@example.com")
            : SubscribeAsync(factory.CreateClientFor(b), false, $"a-{a:N}@example.com")));

        answers.ShouldAllBe(r => r.StatusCode == HttpStatusCode.OK);
    }

    [Fact]
    public async Task The_discount_of_an_abandoned_checkout_comes_back_after_a_day()
    {
        var me = await ContributorAsync(300);
        var checkout = await ReadAsync<CheckoutResponse>(await SubscribeAsync(me, useCredits: true));
        (await AccountAsync(me)).CreditCents.ShouldBe(0, "the bank page may still be open");

        await MakeOlderAsync(checkout.Payment.Id, TimeSpan.FromHours(25));

        (await AccountAsync(me)).CreditCents.ShouldBe(300);
        (await AccountAsync(me)).CreditCents.ShouldBe(300, "it comes back once");
        (await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct))).Single().Status.ShouldBe("failed");
    }

    [Fact]
    public async Task A_late_success_is_honoured_and_uses_the_returned_discount_again()
    {
        var me = await ContributorAsync(300);
        var checkout = await ReadAsync<CheckoutResponse>(await SubscribeAsync(me, useCredits: true));

        (await CallbackAsync(me, checkout.Payment.Id, "failure")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await AccountAsync(me)).CreditCents.ShouldBe(300);
        (await CallbackAsync(me, checkout.Payment.Id, "success")).StatusCode.ShouldBe(HttpStatusCode.OK);

        var account = await AccountAsync(me);
        account.PaidUntil.ShouldNotBeNull();
        account.CreditCents.ShouldBe(0);
    }

    [Theory]
    [InlineData("0.01", "USD")]
    [InlineData("5.00", "UAH")]
    [InlineData("five", "USD")]
    public async Task A_payment_of_another_amount_or_currency_does_not_count(string amount, string currency)
    {
        var me = factory.CreateClientFor();
        var checkout = await ReadAsync<CheckoutResponse>(await SubscribeAsync(me, useCredits: false));

        await CallbackAsync(me, checkout.Payment.Id, "success", amount, currency);
        (await AccountAsync(me)).PaidUntil.ShouldBeNull();

        await CallbackAsync(me, checkout.Payment.Id, "success", "5.00", "USD");
        (await AccountAsync(me)).PaidUntil.ShouldNotBeNull();
    }

    [Fact]
    public async Task A_refund_is_shown_to_the_payer_and_to_the_admin()
    {
        var admin = factory.CreateClientFor(null, "admin");
        async Task<long> RefundedAsync() => (await ReadAsync<StatsResponse>(await admin.GetAsync("/admin/stats", Ct))).Counters["refundedCents"];
        var before = await RefundedAsync();
        var me = factory.CreateClientFor();
        var checkout = await ReadAsync<CheckoutResponse>(await me.PostAsJsonAsync("/subscription", new SubscribeRequest(3, false, null), Ct));
        await CallbackAsync(me, checkout.Payment.Id, "success");

        (await CallbackAsync(me, checkout.Payment.Id, "reversed")).StatusCode.ShouldBe(HttpStatusCode.OK);

        (await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct))).Single().Status.ShouldBe("refunded");
        (await RefundedAsync()).ShouldBe(before + 1_500);
    }

    [Fact]
    public async Task A_refund_ends_the_paid_term_at_once_and_returns_the_discount()
    {
        var friend = Guid.NewGuid();
        await RegisteredAsync(friend, $"gift-{friend:N}@example.com");
        var payer = await ContributorAsync(200);
        var first = await ReadAsync<CheckoutResponse>(await SubscribeAsync(payer, useCredits: true, $"gift-{friend:N}@example.com"));
        await CallbackAsync(payer, first.Payment.Id, "success");
        var second = await ReadAsync<CheckoutResponse>(await SubscribeAsync(payer, useCredits: false, $"gift-{friend:N}@example.com"));
        await CallbackAsync(payer, second.Payment.Id, "success");
        (await AccountAsync(payer)).CreditCents.ShouldBe(0);

        (await CallbackAsync(payer, first.Payment.Id, "reversed")).EnsureSuccessStatusCode();

        (await AccountAsync(payer)).CreditCents.ShouldBe(200);
        var left = await AccountAsync(factory.CreateClientFor(friend));
        left.PaidUntil.ShouldNotBeNull().ShouldBe(left.TrialEndsAt.AddMonths(1), TimeSpan.FromSeconds(1), "the second payment stands");

        (await CallbackAsync(payer, first.Payment.Id, "reversed")).EnsureSuccessStatusCode(); // told twice
        (await CallbackAsync(payer, second.Payment.Id, "reversed")).EnsureSuccessStatusCode();

        (await AccountAsync(payer)).CreditCents.ShouldBe(200);
        (await AccountAsync(factory.CreateClientFor(friend))).PaidUntil.ShouldBeNull();
    }

    [Fact]
    public async Task A_part_of_the_money_given_back_is_in_the_books_and_the_subscription_stays()
    {
        var admin = factory.CreateClientFor(null, "admin");
        async Task<(long Revenue, long Refunded)> BooksAsync()
        {
            var counters = (await ReadAsync<StatsResponse>(await admin.GetAsync("/admin/stats", Ct))).Counters;
            return (counters["revenueCents"], counters["refundedCents"]);
        }

        var before = await BooksAsync();
        var me = factory.CreateClientFor();
        var checkout = await ReadAsync<CheckoutResponse>(await SubscribeAsync(me, useCredits: false));
        await CallbackAsync(me, checkout.Payment.Id, "success");

        (await CallbackAsync(me, checkout.Payment.Id, "partly-reversed", "2.00")).EnsureSuccessStatusCode();

        var payment = (await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct))).Single();
        payment.Status.ShouldBe("succeeded");
        payment.RefundedCents.ShouldBe(200);
        (await AccountAsync(me)).PaidUntil.ShouldNotBeNull();
        (await BooksAsync()).ShouldBe((before.Revenue + 300, before.Refunded + 200));
    }

    [Fact]
    public async Task A_payer_who_changes_their_mind_gets_the_discount_back_at_once()
    {
        var me = await ContributorAsync(300);
        var id = (await ReadAsync<CheckoutResponse>(await SubscribeAsync(me, useCredits: true))).Payment.Id;
        Task<HttpResponseMessage> CancelAsync(HttpClient who) => who.PostAsync($"/payments/{id}/cancel", null, Ct);

        (await CancelAsync(factory.CreateClientFor())).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        var cancelled = await ReadAsync<PaymentResponse>(await CancelAsync(me));

        (cancelled.Status, cancelled.FailureReason).ShouldBe(("failed", "cancelled"));
        (await AccountAsync(me)).CreditCents.ShouldBe(300);
        (await CancelAsync(me)).EnsureSuccessStatusCode();
        (await AccountAsync(me)).CreditCents.ShouldBe(300, "it comes back once");
    }

    [Fact]
    public async Task Abandoned_checkouts_are_closed_although_nobody_opens_the_page()
    {
        var userId = Guid.NewGuid();
        await DatasetApprovedAsync(Guid.NewGuid(), userId, 300, Guid.NewGuid(), boxes: 1);
        var checkout = await ReadAsync<CheckoutResponse>(await SubscribeAsync(factory.CreateClientFor(userId), useCredits: true));
        await MakeOlderAsync(checkout.Payment.Id, TimeSpan.FromHours(25));

        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<BillingService>().CloseAbandonedAsync(payerId: null, Ct);

        var db = scope.ServiceProvider.GetRequiredService<BillingDb>();
        (await db.Accounts.AsNoTracking().SingleAsync(a => a.UserId == userId, Ct)).CreditCents.ShouldBe(300);
        (await db.Payments.AsNoTracking().SingleAsync(p => p.Id == checkout.Payment.Id, Ct)).FailureReason.ShouldBe("notPaid");
    }

    [Theory]
    [InlineData(null, 1, "Підписка SensePath, 1 міс.")]
    [InlineData("uk", 3, "Підписка SensePath, 3 міс.")]
    [InlineData("en", 1, "SensePath subscription, 1 month")]
    [InlineData("en", 3, "SensePath subscription, 3 months")]
    public async Task The_payment_page_speaks_the_language_of_the_site(string? language, int months, string description)
    {
        var checkout = await ReadAsync<CheckoutResponse>(
            await factory.CreateClientFor().PostAsJsonAsync("/subscription", new SubscribeRequest(months, false, null, language), Ct));

        checkout.Checkout.ShouldNotBeNull().Fields["description"].ShouldBe(description);
    }

    [Fact]
    public async Task The_person_somebody_paid_for_does_not_see_how_the_payer_did_it()
    {
        var friend = Guid.NewGuid();
        await RegisteredAsync(friend, $"friend-{friend:N}@example.com");
        var payer = await ContributorAsync(200);
        var failed = await ReadAsync<CheckoutResponse>(await SubscribeAsync(payer, useCredits: false, $"friend-{friend:N}@example.com"));
        await CallbackAsync(payer, failed.Payment.Id, "failure");
        await SubscribeAsync(payer, useCredits: false, $"friend-{friend:N}@example.com"); // the page is still open
        var paid = await ReadAsync<CheckoutResponse>(await SubscribeAsync(payer, useCredits: true, $"friend-{friend:N}@example.com"));
        await CallbackAsync(payer, paid.Payment.Id, "success");

        var seen = (await ReadAsync<List<PaymentResponse>>(await factory.CreateClientFor(friend).GetAsync("/payments", Ct))).ShouldHaveSingleItem();

        (seen.Id, seen.Sponsored, seen.PaidByMe).ShouldBe((paid.Payment.Id, true, false));
        (seen.PriceCents, seen.CreditCents, seen.AmountCents).ShouldBe((500, 0, 500));
        (await ReadAsync<List<PaymentResponse>>(await payer.GetAsync("/payments", Ct))).Count.ShouldBe(3);
    }

    private async Task MakeOlderAsync(Guid paymentId, TimeSpan age)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BillingDb>();
        var createdAt = DateTimeOffset.UtcNow - age;
        await db.Payments.Where(p => p.Id == paymentId).ExecuteUpdateAsync(p => p.SetProperty(x => x.CreatedAt, createdAt), Ct);
    }

    [Fact]
    public async Task A_sponsor_pays_for_someone_found_by_email()
    {
        var beneficiaryId = Guid.NewGuid();
        await RegisteredAsync(beneficiaryId, $"user-{beneficiaryId:N}@example.com");
        var sponsor = factory.CreateClientFor();

        var unknown = await sponsor.PostAsJsonAsync("/subscription", new SubscribeRequest(1, false, "nobody@example.com"), Ct);
        unknown.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var checkout = await ReadAsync<CheckoutResponse>(
            await sponsor.PostAsJsonAsync("/subscription", new SubscribeRequest(1, false, $"USER-{beneficiaryId:N}@example.com"), Ct));
        await CallbackAsync(sponsor, checkout.Payment.Id, "success");

        var beneficiary = await ReadAsync<AccountResponse>(await factory.CreateClientFor(beneficiaryId).GetAsync("/account", Ct));
        beneficiary.PaidUntil.ShouldNotBeNull();
        (await ReadAsync<List<PaymentResponse>>(await factory.CreateClientFor(beneficiaryId).GetAsync("/payments", Ct)))
            .ShouldHaveSingleItem().Sponsored.ShouldBeTrue();
    }

    [Fact]
    public async Task Checkouts_are_limited_per_person_so_nobody_can_test_a_list_of_addresses()
    {
        await using var strict = factory.WithWebHostBuilder(b => b.UseSetting("Checkout:AttemptsPerHour", "2"));
        async Task<HttpStatusCode> GuessAsync(HttpClient as_, string email)
        {
            using var client = strict.CreateClient();
            client.DefaultRequestHeaders.Authorization = as_.DefaultRequestHeaders.Authorization;
            return (await client.PostAsJsonAsync("/subscription", new SubscribeRequest(1, false, email), Ct)).StatusCode;
        }

        var curious = factory.CreateClientFor();
        (await GuessAsync(curious, "a@example.com")).ShouldBe(HttpStatusCode.BadRequest);
        (await GuessAsync(curious, "b@example.com")).ShouldBe(HttpStatusCode.BadRequest);
        (await GuessAsync(curious, "c@example.com")).ShouldBe(HttpStatusCode.TooManyRequests);
        (await GuessAsync(factory.CreateClientFor(), "a@example.com")).ShouldBe(HttpStatusCode.BadRequest);

        using var buyer = strict.CreateClient();
        buyer.DefaultRequestHeaders.Authorization = curious.DefaultRequestHeaders.Authorization;
        (await buyer.PostAsJsonAsync("/subscription", new SubscribeRequest(1, false, null), Ct)).StatusCode.ShouldBe(HttpStatusCode.TooManyRequests, "every checkout is a page at the provider");
    }

    [Fact]
    public async Task Other_services_ask_for_the_entitlement_over_grpc()
    {
        var userId = Guid.NewGuid();
        await RegisteredAsync(userId, $"grpc-{userId:N}@example.com");

        var answer = await Grpc().CheckAsync(new CheckRequest { UserId = userId.ToString() }, cancellationToken: Ct);

        answer.Active.ShouldBeTrue();
        answer.Status.ShouldBe(SubscriptionStatus.Trial);
        answer.ActiveUntil.ToDateTimeOffset().ShouldBeGreaterThan(DateTimeOffset.UtcNow.AddDays(29));
    }

    [Theory]
    [InlineData("POST", "/subscription", "{bad json")]
    [InlineData("POST", "/subscription", "")]
    public async Task A_body_that_cannot_be_read_gets_a_400_with_an_explanation(string method, string path, string body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Parse(method), path) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };

        var response = await factory.CreateClientFor().SendAsync(request, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType.ShouldNotBeNull().MediaType.ShouldBe("application/problem+json");
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidRequest");
    }

    [Fact]
    public async Task Only_an_admin_changes_prices_and_trial()
    {
        var change = new ChangePricesRequest(700, 14);
        (await factory.CreateClientFor().PutAsJsonAsync("/admin/prices", change, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        var admin = factory.CreateClientFor(null, "admin");
        var wrong = await admin.PutAsJsonAsync("/admin/prices", change with { TrialDays = 1000 }, Ct);
        wrong.StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var saved = await ReadAsync<PricesResponse>(await admin.PutAsJsonAsync("/admin/prices", change, Ct));
        saved.MonthlyCents.ShouldBe(700);
        var action = (await ReadAsync<List<SensePath.ServiceDefaults.AdminActionResponse>>(await admin.GetAsync("/admin/journal", Ct)))[0];
        (action.Kind, action.Subject, action.Details).ShouldBe(("pricesChanged", "USD", "500 30 700 14"));
        await admin.PutAsJsonAsync("/admin/prices", new ChangePricesRequest(500, 30), Ct); // restore for other tests
    }

    private Task DatasetApprovedAsync(Guid datasetId, Guid ownerId, int labeledPhotos, Guid adminId, int boxes, DateTimeOffset? at = null) => DeliverAsync(
        new SensePath.Contracts.Catalog.V1.DatasetReady
        {
            DatasetId = datasetId.ToString(),
            OwnerId = ownerId.ToString(),
            LabeledImageCount = labeledPhotos,
            ImageCount = labeledPhotos + 1,
            AnnotationCount = boxes + 100, // the catalogue had these ready
            CheckedBy = { new SensePath.Contracts.Catalog.V1.CheckedBoxes { AnnotatorId = adminId.ToString(), BoxCount = boxes } },
            ApprovedAt = Timestamp.FromDateTimeOffset(at ?? DateTimeOffset.UtcNow),
        },
        datasetId);

    [Fact]
    public async Task Nobody_earns_a_discount_by_approving_their_own_dataset()
    {
        var adminId = Guid.NewGuid();

        await DatasetApprovedAsync(Guid.NewGuid(), adminId, labeledPhotos: 120, adminId, boxes: 300);

        (await AccountAsync(factory.CreateClientFor(adminId, "admin", "user"))).CreditCents.ShouldBe(0);
    }

    [Fact]
    public async Task An_owner_among_the_checkers_does_not_cost_the_others_their_discount()
    {
        var (owner, other) = (Guid.NewGuid(), Guid.NewGuid());
        await DeliverAsync(
            new SensePath.Contracts.Catalog.V1.DatasetReady
            {
                DatasetId = Guid.NewGuid().ToString(),
                OwnerId = owner.ToString(),
                LabeledImageCount = 4,
                CheckedBy =
                {
                    new SensePath.Contracts.Catalog.V1.CheckedBoxes { AnnotatorId = owner.ToString(), BoxCount = 9 },
                    new SensePath.Contracts.Catalog.V1.CheckedBoxes { AnnotatorId = other.ToString(), BoxCount = 2 },
                },
                ApprovedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            },
            Guid.NewGuid());

        (await AccountAsync(factory.CreateClientFor(owner))).CreditCents.ShouldBe(4);
        (await AccountAsync(factory.CreateClientFor(other))).CreditCents.ShouldBe(2);
    }

    [Fact]
    public async Task Annotators_earn_for_each_round_of_checking_and_a_round_told_twice_counts_once()
    {
        var (datasetId, ownerId, annotator) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        var first = DateTimeOffset.UtcNow.AddHours(-1);
        Task CheckedAsync(int count, DateTimeOffset at) => DeliverAsync(
            new SensePath.Contracts.Catalog.V1.PhotosChecked
            {
                DatasetId = datasetId.ToString(),
                CheckedBy = { new SensePath.Contracts.Catalog.V1.CheckedBoxes { AnnotatorId = annotator.ToString(), BoxCount = count } },
                CheckedAt = Timestamp.FromDateTimeOffset(at),
            },
            datasetId);
        Task ReadyAsync(int newPhotos, DateTimeOffset at) => DeliverAsync(
            new SensePath.Contracts.Catalog.V1.DatasetReady
            {
                DatasetId = datasetId.ToString(),
                OwnerId = ownerId.ToString(),
                LabeledImageCount = newPhotos,
                ChecksAnnounced = true,
                CheckedBy = { new SensePath.Contracts.Catalog.V1.CheckedBoxes { AnnotatorId = annotator.ToString(), BoxCount = 50 } },
                ApprovedAt = Timestamp.FromDateTimeOffset(at),
            },
            datasetId);

        await CheckedAsync(5, first);
        await CheckedAsync(5, first);
        await ReadyAsync(3, first);
        await ReadyAsync(3, first);
        (await AccountAsync(factory.CreateClientFor(annotator))).CreditCents.ShouldBe(5);
        (await AccountAsync(factory.CreateClientFor(ownerId))).CreditCents.ShouldBe(3);

        // The owner added photos and sent the dataset again.
        await CheckedAsync(2, first.AddMinutes(30));
        await ReadyAsync(1, first.AddMinutes(30));
        (await AccountAsync(factory.CreateClientFor(annotator))).CreditCents.ShouldBe(7);
        (await AccountAsync(factory.CreateClientFor(ownerId))).CreditCents.ShouldBe(4);
    }

    [Fact]
    public async Task Verified_labels_earn_credits_for_the_uploader_and_the_reviewer_once_and_lower_the_price()
    {
        var ownerId = Guid.NewGuid();
        var adminId = Guid.NewGuid();
        var datasetId = Guid.NewGuid();

        var at = DateTimeOffset.UtcNow;
        await DatasetApprovedAsync(datasetId, ownerId, labeledPhotos: 120, adminId, boxes: 300, at);
        await DatasetApprovedAsync(datasetId, ownerId, labeledPhotos: 120, adminId, boxes: 300, at); // the same approval resent

        var owner = factory.CreateClientFor(ownerId);
        (await ReadAsync<AccountResponse>(await owner.GetAsync("/account", Ct))).CreditCents.ShouldBe(120);
        (await ReadAsync<AccountResponse>(await factory.CreateClientFor(adminId).GetAsync("/account", Ct))).CreditCents.ShouldBe(300);
        var contributions = await ReadAsync<List<ContributionResponse>>(await owner.GetAsync("/contributions", Ct));
        contributions.ShouldHaveSingleItem().Kind.ShouldBe("labeledPhotos");

        var checkout = await ReadAsync<CheckoutResponse>(await owner.PostAsJsonAsync("/subscription", new SubscribeRequest(1, true, null), Ct));
        checkout.Payment.CreditCents.ShouldBe(120);
        checkout.Payment.AmountCents.ShouldBe(500 - 120);
        (await ReadAsync<AccountResponse>(await owner.GetAsync("/account", Ct))).CreditCents.ShouldBe(0);
    }

    [Fact]
    public async Task Every_annotator_of_a_dataset_earns_for_their_own_boxes_and_old_approvals_still_count()
    {
        var (first, second, old) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        await DeliverApprovalAsync(new()
        {
            LabeledImageCount = 3,
            CheckedBy =
            {
                new SensePath.Contracts.Catalog.V1.CheckedBoxes { AnnotatorId = first.ToString(), BoxCount = 7 },
                new SensePath.Contracts.Catalog.V1.CheckedBoxes { AnnotatorId = second.ToString(), BoxCount = 2 },
            },
        });
        await DeliverApprovalAsync(new() { AnnotationCount = 5, ApprovedBy = old.ToString() });

        (await AccountAsync(factory.CreateClientFor(first))).CreditCents.ShouldBe(7);
        (await AccountAsync(factory.CreateClientFor(second))).CreditCents.ShouldBe(2);
        (await AccountAsync(factory.CreateClientFor(old))).CreditCents.ShouldBe(5);
    }

    private Task DeliverApprovalAsync(SensePath.Contracts.Catalog.V1.DatasetReady ready)
    {
        var dataset = Guid.NewGuid();
        (ready.DatasetId, ready.OwnerId, ready.ApprovedAt) = (dataset.ToString(), Guid.NewGuid().ToString(), Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow));
        return DeliverAsync(ready, dataset);
    }

    [Fact]
    public async Task A_deleted_account_leaves_only_the_record_of_paid_money()
    {
        var userId = Guid.NewGuid();
        var email = $"{userId:N}@example.com";
        await RegisteredAsync(userId, email);
        await DatasetApprovedAsync(Guid.NewGuid(), userId, 40, Guid.NewGuid(), boxes: 1);
        var user = factory.CreateClientFor(userId);
        var paid = (await ReadAsync<CheckoutResponse>(await SubscribeAsync(user, useCredits: false))).Payment.Id;
        (await CallbackAsync(user, paid, "success")).EnsureSuccessStatusCode();
        var unpaid = (await ReadAsync<CheckoutResponse>(await SubscribeAsync(user, useCredits: false))).Payment.Id;

        await DeliverAsync(new UserDeleted { UserId = userId.ToString(), DeletedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, userId);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BillingDb>();
        (await db.Accounts.CountAsync(a => a.UserId == userId || a.Email == email, Ct)).ShouldBe(0);
        (await db.Contributions.CountAsync(c => c.UserId == userId, Ct)).ShouldBe(0);
        (await db.Payments.Where(p => p.Id == paid || p.Id == unpaid).Select(p => p.Id).ToListAsync(Ct)).ShouldBe([paid]);

        // The token of another tab works for some minutes more, and a check of the person's photos may still be on its way.
        (await user.GetAsync("/account", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        await DatasetApprovedAsync(Guid.NewGuid(), userId, 40, userId, boxes: 1);
        await DatasetApprovedAsync(Guid.NewGuid(), userId, 40, Guid.NewGuid(), boxes: 1);
        (await db.Accounts.CountAsync(a => a.UserId == userId, Ct)).ShouldBe(0);
    }
}
