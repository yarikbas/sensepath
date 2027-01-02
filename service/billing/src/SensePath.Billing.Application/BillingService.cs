using Microsoft.Extensions.Logging;
using SensePath.Billing.Domain;

namespace SensePath.Billing.Application;

public sealed record AccountView(Account Account, SubscriptionStatus Status, BillingSettings Prices);

public sealed record CheckoutResult(Payment Payment, CheckoutForm? Form);

/// <summary>Trials, subscriptions and the discount from contributions.</summary>
public sealed partial class BillingService(IBillingStore store, IPaymentProvider provider, TimeProvider clock, ILogger<BillingService> logger)
{
    public async Task<AccountView> AccountAsync(Caller caller, CancellationToken ct)
    {
        await CloseAbandonedAsync(caller.UserId, ct);
        var prices = await store.SettingsAsync(ct);
        await store.LockAccountsAsync([caller.UserId], ct);
        var account = await AccountOfAsync(caller.UserId, string.Empty, prices, ct);
        await store.SaveAsync(ct);
        return new AccountView(account, account.StatusAt(clock.GetUtcNow()), prices);
    }

    /// <summary>identity.user-events: every new user starts a trial.</summary>
    public async Task UserRegisteredAsync(Guid userId, string email, CancellationToken ct)
    {
        var prices = await store.SettingsAsync(ct);
        await AccountOfAsync(userId, email, prices, ct);
        await store.SaveAsync(ct);
    }

    /// <summary>
    /// The account with its email, the discount and unfinished checkouts go. Paid money stays in the books: an amount
    /// and a date with an id that belongs to nobody any more.
    /// </summary>
    public async Task UserDeletedAsync(Guid userId, CancellationToken ct)
    {
        await store.LockAccountsAsync([userId], ct);
        await store.DeleteUserAsync(userId, clock.GetUtcNow(), ct);
    }

    /// <param name="language">In which the provider's page names what is paid for: "uk" or "en".</param>
    public async Task<CheckoutResult> SubscribeAsync(Caller caller, int months, bool useCredits, string? beneficiaryEmail, string? language, CancellationToken ct)
    {
        await CloseAbandonedAsync(caller.UserId, ct);
        var prices = await store.SettingsAsync(ct);
        var beneficiaryId = caller.UserId;
        if (!string.IsNullOrWhiteSpace(beneficiaryEmail))
        {
            beneficiaryId = await store.FindUserIdByEmailAsync(beneficiaryEmail.Trim().ToLowerInvariant(), ct)
                ?? throw new DomainException("BeneficiaryNotFound", "No SensePath user has this email.");
        }

        await store.LockAccountsAsync([caller.UserId, beneficiaryId], ct);
        var payer = await AccountOfAsync(caller.UserId, string.Empty, prices, ct);
        if (beneficiaryId != caller.UserId)
        {
            await AccountOfAsync(beneficiaryId, string.Empty, prices, ct);
        }

        var credits = useCredits
            ? payer.TakeCredits(Payment.CreditsToUse(Math.Clamp(months, 0, Payment.MaxMonths), prices, payer.CreditCents, provider.MinimumCents))
            : 0;
        Payment payment;
        try
        {
            payment = Payment.Subscription(payer.UserId, beneficiaryId, months, prices, credits, clock.GetUtcNow());
        }
        catch (DomainException)
        {
            payer.ReturnCredits(credits);
            throw;
        }

        return await StartAsync(payment, CheckoutText.Subscription(language, months), ct);
    }

    /// <summary>
    /// The provider's callback. Unknown, forged or repeated notices change nothing. A provider proves itself with a
    /// signature and has no <paramref name="sender"/>; without a provider only the payer may report the result.
    /// </summary>
    public async Task<bool> NoticeAsync(Caller? sender, ProviderCallback callback, CancellationToken ct)
    {
        var notice = provider.Read(callback);
        if (notice is null || notice.Result == PaymentResult.Processing)
        {
            return notice is not null;
        }

        if (await store.FindPartiesAsync(notice.PaymentId, ct) is not { } parties)
        {
            return false;
        }

        if (provider.PayerReports && sender?.UserId != parties.PayerId)
        {
            return false;
        }

        await RecordAsync(notice, parties, ct);
        return true;
    }

    /// <summary>
    /// The payer is back from the provider's page: ask the provider at once instead of waiting for its callback, which
    /// never reaches a computer at home. The answer comes from the provider, so it does not matter who asks; other
    /// people still learn nothing about the payment.
    /// </summary>
    public async Task<Payment> ConfirmAsync(Caller caller, string reference, CancellationToken ct)
    {
        if (await provider.FindAsync(reference, ct) is not { } notice
            || await store.FindPartiesAsync(notice.PaymentId, ct) is not { } parties
            || parties.PayerId != caller.UserId)
        {
            throw new NotFoundException("Payment not found.");
        }

        return await RecordAsync(notice, parties, ct);
    }

    /// <summary>
    /// The payer does not want to pay after all: the page is closed and the discount is free again. If the money has come
    /// already, the payment counts.
    /// </summary>
    public async Task<Payment> CancelAsync(Caller caller, Guid paymentId, CancellationToken ct)
    {
        var payment = await store.FindPaymentAsync(paymentId, ct);
        if (payment is null || payment.PayerId != caller.UserId)
        {
            throw new NotFoundException("Payment not found.");
        }

        if (payment.Status != PaymentStatus.Pending)
        {
            return payment;
        }

        var end = payment.ProviderReference is { } reference ? await provider.CloseAsync(reference, ct) : null;
        return await RecordAsync(end is { Result: PaymentResult.Succeeded } ? end : Failed(paymentId, PaymentFailure.Cancelled), (payment.PayerId, payment.BeneficiaryId), ct);
    }

    /// <summary>
    /// Closes the checkouts nobody paid for a day, so that their discount can be used again. The provider is asked first:
    /// somebody may have paid and closed the tab.
    /// </summary>
    /// <param name="payerId">Null: of everybody, for the hourly job.</param>
    public async Task CloseAbandonedAsync(Guid? payerId, CancellationToken ct)
    {
        foreach (var checkout in await store.UnpaidAsync(payerId, clock.GetUtcNow() - Payment.PayWithin, ct))
        {
            try
            {
                var end = checkout.Reference is { } reference ? await provider.CloseAsync(reference, ct) : null;
                var notice = end is { Result: PaymentResult.Succeeded } ? end : Failed(checkout.PaymentId, PaymentFailure.NotPaid);
                await RecordAsync(notice, (checkout.PayerId, checkout.BeneficiaryId), ct);
            }
            catch (PaymentProviderException e)
            {
                LogNotClosed(logger, e, checkout.PaymentId); // the next time does it
            }
        }
    }

    private static PaymentNotice Failed(Guid paymentId, string reason) => new(paymentId, PaymentResult.Failed, reason, null);

    private async Task<Payment> RecordAsync(PaymentNotice notice, (Guid PayerId, Guid BeneficiaryId) parties, CancellationToken ct)
    {
        await store.LockAccountsAsync([parties.PayerId, parties.BeneficiaryId], ct);
        var payment = await store.FindPaymentAsync(notice.PaymentId, ct) ?? throw new NotFoundException("Payment not found.");
        if (notice.Result == PaymentResult.Processing)
        {
            // Not paid yet: nothing to record.
        }
        else if (notice.Result == PaymentResult.Refunded)
        {
            await RefundedAsync(payment, ct);
        }
        else if (notice.Result == PaymentResult.PartlyRefunded)
        {
            payment.RefundPart(notice.Charged?.Cents ?? 0);
        }
        else if (notice.Result == PaymentResult.Failed)
        {
            await FailedAsync(payment, notice.Reason ?? PaymentFailure.Declined, ct);
        }
        else if (notice.Charged is { } charged && charged != new Charge(payment.AmountCents, payment.Currency))
        {
            LogWrongSum(logger, payment.Id, charged.Cents, charged.Currency, payment.AmountCents, payment.Currency);
            await FailedAsync(payment, PaymentFailure.WrongSum, ct);
        }
        else
        {
            await SucceededAsync(payment, ct);
        }

        await store.SaveAsync(ct);
        return payment;
    }

    /// <summary>
    /// catalog.dataset-events DatasetReady: the uploader earns 1 cent per new photo, once per approval. A dataset that was
    /// changed and approved again brings only its new photos.
    /// </summary>
    /// <param name="checkedBoxes">Boxes by annotator, from the time when they were paid for together with the dataset.</param>
    public async Task DatasetApprovedAsync(Guid datasetId, Guid ownerId, int labeledPhotos, IReadOnlyDictionary<Guid, int> checkedBoxes, DateTimeOffset at, CancellationToken ct)
    {
        var others = checkedBoxes.Where(c => c.Key != ownerId).ToDictionary();
        if (checkedBoxes.Count > 0 && others.Count == 0)
        {
            return; // nobody checked the labels but their author
        }

        var prices = await store.SettingsAsync(ct);
        await store.LockAccountsAsync([ownerId, .. others.Keys], ct);
        await EarnAsync(datasetId, ownerId, ContributionKind.LabeledPhotos, labeledPhotos, at, prices, ct);
        await EarnForChecksAsync(datasetId, others, at, prices, ct);
        await store.SaveAsync(ct);
    }

    /// <summary>
    /// catalog.dataset-events PhotosChecked: each annotator earns 1 cent per box and per refused photo, whatever the owner
    /// does with the dataset then.
    /// </summary>
    /// <param name="checks">Boxes and refusals by annotator.</param>
    public async Task PhotosCheckedAsync(Guid datasetId, IReadOnlyDictionary<Guid, int> checks, DateTimeOffset at, CancellationToken ct)
    {
        var prices = await store.SettingsAsync(ct);
        await store.LockAccountsAsync([.. checks.Keys], ct);
        await EarnForChecksAsync(datasetId, checks, at, prices, ct);
        await store.SaveAsync(ct);
    }

    private async Task EarnForChecksAsync(Guid datasetId, IReadOnlyDictionary<Guid, int> checks, DateTimeOffset at, BillingSettings prices, CancellationToken ct)
    {
        foreach (var (annotator, count) in checks)
        {
            await EarnAsync(datasetId, annotator, ContributionKind.VerifiedBoxes, count, at, prices, ct);
        }
    }

    public Task<IReadOnlyList<Contribution>> ContributionsAsync(Caller caller, CancellationToken ct) => store.ContributionsAsync(caller.UserId, ct);

    private async Task EarnAsync(Guid datasetId, Guid userId, ContributionKind kind, int count, DateTimeOffset at, BillingSettings prices, CancellationToken ct)
    {
        if (count <= 0 || await store.ContributionExistsAsync(datasetId, userId, kind, at, ct) || await store.IsDeletedAsync(userId, ct))
        {
            return;
        }

        var contribution = Contribution.Earned(datasetId, userId, kind, count, at);
        store.Add(contribution);
        (await AccountOfAsync(userId, string.Empty, prices, ct)).Earn(contribution.CreditCents);
    }

    public async Task<IReadOnlyList<Payment>> PaymentsAsync(Caller caller, CancellationToken ct) => await store.PaymentsAsync(caller.UserId, ct);

    public async Task<(bool Active, SubscriptionStatus Status, DateTimeOffset? Until)> EntitlementAsync(Guid userId, CancellationToken ct)
    {
        var account = await store.FindAccountAsync(userId, ct);
        if (account is null)
        {
            // Not opened yet (the registration event is on its way): treat as a fresh trial.
            return (true, SubscriptionStatus.Trial, null);
        }

        var status = account.StatusAt(clock.GetUtcNow());
        return (status != SubscriptionStatus.Expired, status, account.ActiveUntil);
    }

    public Task<BillingSettings> SettingsAsync(CancellationToken ct) => store.SettingsAsync(ct);

    public async Task<BillingSettings> ChangeSettingsAsync(Caller caller, long monthlyCents, int trialDays, CancellationToken ct)
    {
        if (!caller.IsAdmin)
        {
            throw new ForbiddenException("Only an admin can change prices.");
        }

        var settings = await store.SettingsAsync(ct);
        if (monthlyCents < provider.MinimumCents)
        {
            throw new DomainException("PriceBelowMinimum", $"The payment provider takes no less than {provider.MinimumCents} cents.");
        }

        var before = (settings.MonthlyCents, settings.TrialDays);
        settings.Change(monthlyCents, trialDays);
        if (before != (monthlyCents, trialDays))
        {
            store.Record(caller.UserId, "pricesChanged", settings.Currency, $"{before.MonthlyCents} {before.TrialDays} {monthlyCents} {trialDays}");
        }

        await store.SaveAsync(ct);
        return settings;
    }

    private async Task<CheckoutResult> StartAsync(Payment payment, string description, CancellationToken ct)
    {
        store.Add(payment);
        if (payment.AmountCents == 0)
        {
            // Fully covered by credits: nothing to charge.
            payment.Succeed(clock.GetUtcNow());
            await ApplyAsync(payment, ct);
            await store.SaveAsync(ct);
            return new CheckoutResult(payment, null);
        }

        await store.SaveAsync(ct);
        try
        {
            var form = await provider.CheckoutAsync(payment, description, ct);
            payment.OpenedAs(form.Reference);
            await store.SaveAsync(ct);
            return new CheckoutResult(payment, form);
        }
        catch (PaymentProviderException)
        {
            // Nobody saw a page to pay on, so the discount need not wait a day.
            await store.LockAccountsAsync([payment.PayerId], ct);
            await FailedAsync(payment, PaymentFailure.PageFailed, ct);
            await store.SaveAsync(ct);
            throw;
        }
    }

    private async Task SucceededAsync(Payment payment, CancellationToken ct)
    {
        var discountWasReturned = payment.Status == PaymentStatus.Failed;
        if (!payment.Succeed(clock.GetUtcNow()))
        {
            return;
        }

        if (discountWasReturned)
        {
            // If it is spent already, the person keeps it: they paid, so the subscription must not be refused.
            payment.DiscountTakenAgain((await store.FindAccountAsync(payment.PayerId, ct))?.TakeCredits(payment.CreditCents) ?? 0);
        }

        await ApplyAsync(payment, ct);
    }

    /// <summary>The paid term ends at once and the discount goes back to the payer. What other payments bought stays.</summary>
    private async Task RefundedAsync(Payment payment, CancellationToken ct)
    {
        if (!payment.Refund(clock.GetUtcNow()))
        {
            return;
        }

        (await store.FindAccountAsync(payment.PayerId, ct))?.ReturnCredits(payment.CreditCents);
        await ApplyAsync(payment, ct);
    }

    private async Task FailedAsync(Payment payment, string reason, CancellationToken ct)
    {
        if (payment.Fail(reason, clock.GetUtcNow()))
        {
            (await store.FindAccountAsync(payment.PayerId, ct))?.ReturnCredits(payment.CreditCents);
        }
    }

    /// <summary>The payment has just been paid or given back, and is not saved yet.</summary>
    private async Task ApplyAsync(Payment payment, CancellationToken ct)
    {
        if (payment.Kind != PaymentKind.Subscription || await store.FindAccountAsync(payment.BeneficiaryId, ct) is not { } beneficiary)
        {
            return;
        }

        var others = (await store.PaidForAsync(payment.BeneficiaryId, ct)).Where(p => p.Id != payment.Id);
        beneficiary.PaidBy((payment.Status == PaymentStatus.Succeeded ? others.Append(payment) : others).Select(p => (p.Months, p.CompletedAt!.Value)));
    }

    private async Task<Account> AccountOfAsync(Guid userId, string email, BillingSettings prices, CancellationToken ct)
    {
        var account = await store.FindAccountAsync(userId, ct);
        if (account is null)
        {
            account = Account.Open(userId, email, clock.GetUtcNow(), prices.TrialDays);
            store.Add(account);
        }
        else if (email.Length > 0 && account.Email.Length == 0)
        {
            account.SetEmail(email);
        }

        return account;
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Payment {PaymentId}: {Cents} cents {Currency} were charged instead of {ExpectedCents} {ExpectedCurrency}")]
    private static partial void LogWrongSum(ILogger logger, Guid paymentId, long cents, string currency, long expectedCents, string expectedCurrency);

    [LoggerMessage(Level = LogLevel.Warning, Message = "The page of payment {PaymentId} could not be closed; it is tried again later")]
    private static partial void LogNotClosed(ILogger logger, Exception exception, Guid paymentId);
}
