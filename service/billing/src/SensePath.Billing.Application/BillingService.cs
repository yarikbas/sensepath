using SensePath.Billing.Domain;

namespace SensePath.Billing.Application;

public sealed record AccountView(Account Account, SubscriptionStatus Status, BillingSettings Prices);

public sealed record CheckoutResult(Payment Payment, CheckoutForm? Form);

/// <summary>Trials, subscriptions, device purchases and the discount from contributions.</summary>
public sealed class BillingService(IBillingStore store, IPaymentProvider provider, TimeProvider clock)
{
    public async Task<AccountView> AccountAsync(Caller caller, CancellationToken ct)
    {
        var prices = await store.SettingsAsync(ct);
        await store.LockAccountsAsync([caller.UserId], ct);
        var account = await AccountOfAsync(caller.UserId, string.Empty, prices, ct);
        await CloseAbandonedAsync(account, ct);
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
        await store.DeleteUserAsync(userId, ct);
    }

    public async Task<CheckoutResult> SubscribeAsync(Caller caller, int months, bool useCredits, string? beneficiaryEmail, CancellationToken ct)
    {
        var prices = await store.SettingsAsync(ct);
        var beneficiaryId = caller.UserId;
        if (!string.IsNullOrWhiteSpace(beneficiaryEmail))
        {
            beneficiaryId = await store.FindUserIdByEmailAsync(beneficiaryEmail.Trim().ToLowerInvariant(), ct)
                ?? throw new DomainException("BeneficiaryNotFound", "No SensePath user has this email.");
        }

        await store.LockAccountsAsync([caller.UserId, beneficiaryId], ct);
        var payer = await AccountOfAsync(caller.UserId, string.Empty, prices, ct);
        var beneficiary = beneficiaryId == caller.UserId ? payer : await AccountOfAsync(beneficiaryId, string.Empty, prices, ct);
        await CloseAbandonedAsync(payer, ct);

        var credits = useCredits
            ? payer.TakeCredits(Payment.CreditsToUse(Math.Clamp(months, 0, Payment.MaxMonths), prices, payer.CreditCents, provider.MinimumCents))
            : 0;
        Payment payment;
        try
        {
            payment = Payment.Subscription(payer.UserId, beneficiary.UserId, months, prices, credits, clock.GetUtcNow());
        }
        catch (DomainException)
        {
            payer.ReturnCredits(credits);
            throw;
        }

        return await StartAsync(payment, $"SensePath subscription, {months} month(s)", beneficiary, ct);
    }

    public async Task<CheckoutResult> BuyDeviceAsync(Caller caller, CancellationToken ct)
    {
        var prices = await store.SettingsAsync(ct);
        var payer = await AccountOfAsync(caller.UserId, string.Empty, prices, ct);
        return await StartAsync(Payment.Device(payer.UserId, prices, clock.GetUtcNow()), "SensePath device", payer, ct);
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
            payment.Refund(clock.GetUtcNow());
        }
        else if (notice.Result == PaymentResult.Failed)
        {
            await FailedAsync(payment, notice.Reason ?? "declined", ct);
        }
        else if (notice.Charged is { } charged && charged != new Charge(payment.AmountCents, payment.Currency))
        {
            await FailedAsync(payment, $"charged {charged.Cents} cents {charged.Currency} instead of {payment.AmountCents} {payment.Currency}", ct);
        }
        else
        {
            await SucceededAsync(payment, ct);
        }

        await store.SaveAsync(ct);
        return payment;
    }

    /// <summary>
    /// catalog.dataset-events DatasetReady: the uploader earns 1 cent per photo and each annotator 1 cent per box, once per dataset.
    /// </summary>
    /// <param name="checkedBoxes">Boxes by annotator.</param>
    public async Task DatasetApprovedAsync(Guid datasetId, Guid ownerId, int labeledPhotos, IReadOnlyDictionary<Guid, int> checkedBoxes, DateTimeOffset at, CancellationToken ct)
    {
        if (checkedBoxes.ContainsKey(ownerId))
        {
            return; // nobody checked the labels but their author
        }

        var prices = await store.SettingsAsync(ct);
        await store.LockAccountsAsync([ownerId, .. checkedBoxes.Keys], ct);
        await EarnAsync(datasetId, ownerId, ContributionKind.LabeledPhotos, labeledPhotos, at, prices, ct);
        foreach (var (annotator, boxes) in checkedBoxes)
        {
            await EarnAsync(datasetId, annotator, ContributionKind.VerifiedBoxes, boxes, at, prices, ct);
        }

        await store.SaveAsync(ct);
    }

    public Task<IReadOnlyList<Contribution>> ContributionsAsync(Caller caller, CancellationToken ct) => store.ContributionsAsync(caller.UserId, ct);

    private async Task EarnAsync(Guid datasetId, Guid userId, ContributionKind kind, int count, DateTimeOffset at, BillingSettings prices, CancellationToken ct)
    {
        if (count <= 0 || await store.ContributionExistsAsync(datasetId, userId, kind, ct))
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

    public async Task<BillingSettings> ChangeSettingsAsync(Caller caller, long? deviceCents, long monthlyCents, int trialDays, CancellationToken ct)
    {
        if (!caller.IsAdmin)
        {
            throw new ForbiddenException("Only an admin can change prices.");
        }

        var settings = await store.SettingsAsync(ct);
        var device = deviceCents ?? settings.DeviceCents;
        if (Math.Min(device, monthlyCents) < provider.MinimumCents)
        {
            throw new DomainException("PriceBelowMinimum", $"The payment provider takes no less than {provider.MinimumCents} cents.");
        }

        var before = (settings.MonthlyCents, settings.TrialDays);
        settings.Change(device, monthlyCents, trialDays);
        if (before != (monthlyCents, trialDays))
        {
            store.Record(caller.UserId, "pricesChanged", settings.Currency, $"{before.MonthlyCents} {before.TrialDays} {monthlyCents} {trialDays}");
        }

        await store.SaveAsync(ct);
        return settings;
    }

    private async Task<CheckoutResult> StartAsync(Payment payment, string description, Account beneficiary, CancellationToken ct)
    {
        store.Add(payment);
        if (payment.AmountCents == 0)
        {
            // Fully covered by credits: nothing to charge.
            payment.Succeed(clock.GetUtcNow());
            Apply(payment, beneficiary);
            await store.SaveAsync(ct);
            return new CheckoutResult(payment, null);
        }

        await store.SaveAsync(ct);
        try
        {
            return new CheckoutResult(payment, await provider.CheckoutAsync(payment, description, ct));
        }
        catch (PaymentProviderException)
        {
            // Nobody saw a page to pay on, so the discount need not wait a day.
            await store.LockAccountsAsync([payment.PayerId], ct);
            await FailedAsync(payment, "the payment page did not open", ct);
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
            (await store.FindAccountAsync(payment.PayerId, ct))?.TakeCredits(payment.CreditCents);
        }

        var beneficiary = await store.FindAccountAsync(payment.BeneficiaryId, ct);
        if (beneficiary is not null)
        {
            Apply(payment, beneficiary);
        }
    }

    private async Task FailedAsync(Payment payment, string reason, CancellationToken ct)
    {
        if (payment.Fail(reason, clock.GetUtcNow()))
        {
            (await store.FindAccountAsync(payment.PayerId, ct))?.ReturnCredits(payment.CreditCents);
        }
    }

    /// <summary>Closes checkouts nobody paid for a day, so their discount can be used again. The payer's account must be locked.</summary>
    private async Task CloseAbandonedAsync(Account payer, CancellationToken ct)
    {
        foreach (var payment in await store.UnpaidAsync(payer.UserId, clock.GetUtcNow() - Payment.PayWithin, ct))
        {
            await FailedAsync(payment, "not paid within a day", ct);
        }
    }

    private void Apply(Payment payment, Account beneficiary)
    {
        if (payment.Kind == PaymentKind.Device)
        {
            beneficiary.BuyDevice();
        }
        else
        {
            beneficiary.Extend(payment.Months, clock.GetUtcNow());
        }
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
}
