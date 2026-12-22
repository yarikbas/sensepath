using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Grpc.Net.Client;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Billing.Api.Endpoints;
using SensePath.Billing.Infrastructure.Persistence;
using SensePath.Contracts.Billing.V1;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;

namespace SensePath.Billing.IntegrationTests;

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

    private async Task RegisteredAsync(Guid userId, string email)
    {
        var envelope = new EventEnvelope
        {
            EventId = Guid.NewGuid().ToString(),
            EventType = UserRegistered.Descriptor.FullName,
            AggregateId = userId.ToString(),
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(new UserRegistered { UserId = userId.ToString(), Email = email, RegisteredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }),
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

    private async Task<HttpResponseMessage> CallbackAsync(Guid paymentId, string status) =>
        await factory.CreateClient().PostAsync(
            "/payments/callback",
            new FormUrlEncodedContent(new Dictionary<string, string> { ["order_id"] = paymentId.ToString(), ["status"] = status }),
            Ct);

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

        (await CallbackAsync(checkout.Payment.Id, "success")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await CallbackAsync(checkout.Payment.Id, "success")).StatusCode.ShouldBe(HttpStatusCode.OK); // resent: applied once

        var account = await ReadAsync<AccountResponse>(await me.GetAsync("/account", Ct));
        account.PaidUntil.ShouldNotBeNull().ShouldBe(account.TrialEndsAt.AddMonths(2), TimeSpan.FromSeconds(1));
        var payments = await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct));
        payments.ShouldHaveSingleItem().Status.ShouldBe("succeeded");
    }

    [Fact]
    public async Task A_declined_payment_changes_nothing_and_forged_callbacks_are_refused()
    {
        var me = factory.CreateClientFor();
        var checkout = await ReadAsync<CheckoutResponse>(await me.PostAsync("/device", null, Ct));
        checkout.Payment.AmountCents.ShouldBe(15_000);

        (await CallbackAsync(checkout.Payment.Id, "failure")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await CallbackAsync(Guid.NewGuid(), "success")).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var garbage = await factory.CreateClient().PostAsync("/payments/callback", new FormUrlEncodedContent(new Dictionary<string, string> { ["x"] = "y" }), Ct);
        garbage.StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var account = await ReadAsync<AccountResponse>(await me.GetAsync("/account", Ct));
        account.OwnsDevice.ShouldBeFalse();
        (await ReadAsync<List<PaymentResponse>>(await me.GetAsync("/payments", Ct))).Single().Status.ShouldBe("failed");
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
        await CallbackAsync(checkout.Payment.Id, "success");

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

    [Fact]
    public async Task Only_an_admin_changes_prices_and_trial()
    {
        var change = new ChangePricesRequest(20_000, 700, 14);
        (await factory.CreateClientFor().PutAsJsonAsync("/admin/prices", change, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        var admin = factory.CreateClientFor(null, "admin");
        var wrong = await admin.PutAsJsonAsync("/admin/prices", change with { TrialDays = 1000 }, Ct);
        wrong.StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var saved = await ReadAsync<PricesResponse>(await admin.PutAsJsonAsync("/admin/prices", change, Ct));
        saved.MonthlyCents.ShouldBe(700);
        await admin.PutAsJsonAsync("/admin/prices", new ChangePricesRequest(15_000, 500, 30), Ct); // restore for other tests
    }

    private async Task DatasetApprovedAsync(Guid datasetId, Guid ownerId, int labeledPhotos, Guid adminId, int boxes)
    {
        var ready = new SensePath.Contracts.Catalog.V1.DatasetReady
        {
            DatasetId = datasetId.ToString(),
            OwnerId = ownerId.ToString(),
            LabeledImageCount = labeledPhotos,
            ImageCount = labeledPhotos + 1,
            AnnotationCount = boxes,
            ApprovedBy = adminId.ToString(),
            ApprovedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
        };
        var envelope = new EventEnvelope
        {
            EventId = Guid.NewGuid().ToString(),
            EventType = SensePath.Contracts.Catalog.V1.DatasetReady.Descriptor.FullName,
            AggregateId = datasetId.ToString(),
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(ready),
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

    [Fact]
    public async Task Verified_labels_earn_credits_for_the_uploader_and_the_reviewer_once_and_lower_the_price()
    {
        var ownerId = Guid.NewGuid();
        var adminId = Guid.NewGuid();
        var datasetId = Guid.NewGuid();

        await DatasetApprovedAsync(datasetId, ownerId, labeledPhotos: 120, adminId, boxes: 300);
        await DatasetApprovedAsync(datasetId, ownerId, labeledPhotos: 120, adminId, boxes: 300); // the same approval resent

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
}
