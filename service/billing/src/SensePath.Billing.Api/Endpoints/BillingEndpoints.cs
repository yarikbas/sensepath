using System.Security.Claims;
using System.Text.Json;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;
using SensePath.ServiceDefaults;

namespace SensePath.Billing.Api.Endpoints;

/// <param name="MinimumCents">A discount never leaves less than this to pay (0: no limit).</param>
/// <param name="Provider">Who takes the money: "Fake", "Stripe" or "LiqPay".</param>
public sealed record PricesResponse(long MonthlyCents, int TrialDays, string Currency, long MinimumCents, string Provider);

public sealed record AccountResponse(
    string Status,
    DateTimeOffset TrialEndsAt,
    DateTimeOffset? PaidUntil,
    DateTimeOffset ActiveUntil,
    long CreditCents,
    PricesResponse Prices);

/// <param name="BeneficiaryEmail">Pay for someone else (a sponsor); empty to pay for yourself.</param>
/// <param name="Language">Of the site, for the words on the payment page: "uk" or "en".</param>
public sealed record SubscribeRequest(int Months, bool UseCredits, string? BeneficiaryEmail = null, string? Language = null);

/// <param name="FailureReason">A stable word: declined, wrongSum, pageFailed, notPaid or cancelled.</param>
/// <param name="RefundedCents">What the payer got back so far: a part of the sum or all of it.</param>
public sealed record PaymentResponse(
    Guid Id,
    string Kind,
    int Months,
    long PriceCents,
    long CreditCents,
    long AmountCents,
    string Currency,
    string Status,
    bool Sponsored,
    bool PaidByMe,
    string? FailureReason,
    DateTimeOffset CreatedAt,
    DateTimeOffset? CompletedAt,
    long RefundedCents = 0);

public sealed record CheckoutFormResponse(string Url, IReadOnlyDictionary<string, string> Fields);

/// <param name="Checkout">The form to post to the provider; null when credits covered the whole price.</param>
public sealed record CheckoutResponse(PaymentResponse Payment, CheckoutFormResponse? Checkout);

/// <param name="Kind">"labeledPhotos" (your uploaded photos with verified boxes) or "verifiedBoxes" (boxes you verified).</param>
public sealed record ContributionResponse(Guid DatasetId, string Kind, int Count, long CreditCents, DateTimeOffset EarnedAt);

/// <param name="Reference">The checkout as the provider calls it: Stripe adds it to the address it sends the payer back to.</param>
public sealed record ConfirmPaymentRequest(string Reference);

public sealed record ChangePricesRequest(long MonthlyCents, int TrialDays);

internal static class BillingEndpoints
{
    public const string CheckoutRateLimit = "checkout";

    public static IEndpointRouteBuilder MapBillingEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/prices", async (BillingService billing, IPaymentProvider provider, CancellationToken ct) =>
            ToResponse(await billing.SettingsAsync(ct), provider));

        var api = app.MapGroup(string.Empty).RequireAnyRole(SiteRoles.User, SiteRoles.Helper);

        // Annotators earn a discount too and see it here.
        var earning = app.MapGroup(string.Empty);
        earning.MapGet("/account", async (ClaimsPrincipal user, BillingService billing, IPaymentProvider provider, CancellationToken ct) =>
        {
            var view = await billing.AccountAsync(user.ToCaller(), ct);
            var a = view.Account;
            return new AccountResponse(Name(view.Status), a.TrialEndsAt, a.PaidUntil, a.ActiveUntil, a.CreditCents, ToResponse(view.Prices, provider));
        }).RequireAnyRole(SiteRoles.User, SiteRoles.Helper, SiteRoles.Annotator);

        api.MapPost("/subscription", async (SubscribeRequest request, ClaimsPrincipal user, BillingService billing, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return ToResponse(caller, await billing.SubscribeAsync(caller, request.Months, request.UseCredits, request.BeneficiaryEmail, request.Language, ct));
        }).RequireRateLimiting(CheckoutRateLimit);

        api.MapPost("/payments/{id:guid}/cancel", async (Guid id, ClaimsPrincipal user, BillingService billing, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return ToResponse(caller, await billing.CancelAsync(caller, id, ct));
        });

        api.MapPost("/payments/confirm", async (ConfirmPaymentRequest request, ClaimsPrincipal user, BillingService billing, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return ToResponse(caller, await billing.ConfirmAsync(caller, request.Reference, ct));
        });

        api.MapGet("/payments", async (ClaimsPrincipal user, BillingService billing, CancellationToken ct) =>
        {
            var caller = user.ToCaller();
            return (await billing.PaymentsAsync(caller, ct)).Select(p => ToResponse(caller, p)).ToList();
        });

        earning.MapGet("/contributions", async (ClaimsPrincipal user, BillingService billing, CancellationToken ct) =>
            (await billing.ContributionsAsync(user.ToCaller(), ct))
                .Select(c => new ContributionResponse(c.DatasetId, JsonNamingPolicy.CamelCase.ConvertName(c.Kind.ToString()), c.Count, c.CreditCents, c.EarnedAt)).ToList())
            .RequireAnyRole(SiteRoles.Helper, SiteRoles.Annotator);

        app.MapPut("/admin/prices", async (ChangePricesRequest request, ClaimsPrincipal user, BillingService billing, IPaymentProvider provider, CancellationToken ct) =>
            ToResponse(await billing.ChangeSettingsAsync(user.ToCaller(), request.MonthlyCents, request.TrialDays, ct), provider))
            .RequireAnyRole(SiteRoles.Admin);

        // The provider calls this server to server, so it has no user token; the provider's signature is checked instead.
        // The test page has no signature: it calls as the signed-in payer.
        app.MapPost("/payments/callback", async (HttpRequest request, ClaimsPrincipal user, IPaymentProvider provider, BillingService billing, CancellationToken ct) =>
        {
            var sender = user.Identity?.IsAuthenticated == true ? user.ToCaller() : null;
            if (provider.PayerReports && sender is null)
            {
                return Results.Unauthorized();
            }

            return await billing.NoticeAsync(sender, await ReadAsync(request, ct), ct) ? Results.Ok() : Results.BadRequest();
        }).DisableAntiforgery();

        return app;
    }

    private static async Task<ProviderCallback> ReadAsync(HttpRequest request, CancellationToken ct)
    {
        var headers = request.Headers.ToDictionary(h => h.Key, h => h.Value.ToString(), StringComparer.OrdinalIgnoreCase);
        if (request.HasFormContentType)
        {
            var form = await request.ReadFormAsync(ct);
            return new ProviderCallback(form.ToDictionary(f => f.Key, f => f.Value.ToString(), StringComparer.Ordinal), string.Empty, headers);
        }

        using var reader = new StreamReader(request.Body);
        return new ProviderCallback(new Dictionary<string, string>(), await reader.ReadToEndAsync(ct), headers);
    }

    private static string Name(SubscriptionStatus status) => status.ToString().ToLowerInvariant();

    private static PricesResponse ToResponse(BillingSettings s, IPaymentProvider provider) =>
        new(s.MonthlyCents, s.TrialDays, s.Currency, provider.MinimumCents, provider.Name);

    private static CheckoutResponse ToResponse(Caller caller, CheckoutResult result) => new(
        ToResponse(caller, result.Payment),
        result.Form is { } f ? new CheckoutFormResponse(f.Url, f.Fields) : null);

    /// <summary>The person somebody paid for learns the price of the gift, not how the payer covered it.</summary>
    private static PaymentResponse ToResponse(Caller caller, Payment p)
    {
        var isMine = p.PayerId == caller.UserId;
        return new(
            p.Id,
            p.Kind.ToString().ToLowerInvariant(),
            p.Months,
            p.PriceCents,
            isMine ? p.CreditCents : 0,
            isMine ? p.AmountCents : p.PriceCents,
            p.Currency,
            p.Status.ToString().ToLowerInvariant(),
            p.IsSponsored,
            isMine,
            isMine ? p.FailureReason : null,
            p.CreatedAt,
            p.CompletedAt,
            isMine ? p.RefundedCents : 0);
    }
}
