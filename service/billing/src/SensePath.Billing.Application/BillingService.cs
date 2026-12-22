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

    public async Task<CheckoutResult> SubscribeAsync(Caller caller, int months, bool useCredits, string? beneficiaryEmail, CancellationToken ct)
    {
        var prices = await store.SettingsAsync(ct);
        var payer = await AccountOfAsync(caller.UserId, string.Empty, prices, ct);
        var beneficiary = payer;
        if (!string.IsNullOrWhiteSpace(beneficiaryEmail))
        {
            beneficiary = await store.FindAccountByEmailAsync(beneficiaryEmail.Trim().ToLowerInvariant(), ct)
                ?? throw new DomainException("BeneficiaryNotFound", "No SensePath user has this email.");
        }

        var credits = useCredits ? payer.TakeCredits(Payment.MaxCredits(Math.Clamp(months, 0, Payment.MaxMonths), prices)) : 0;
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

    /// <summary>The provider's callback. Unknown, forged or repeated notices change nothing.</summary>
    public async Task<bool> NoticeAsync(IReadOnlyDictionary<string, string> form, CancellationToken ct)
    {
        var notice = provider.Read(form);
        if (notice?.Succeeded is not { } succeeded)
        {
            return notice is not null;
        }

        var payment = await store.FindPaymentAsync(notice.PaymentId, ct);
        if (payment is null)
        {
            return false;
        }

        if (succeeded)
        {
            await SucceededAsync(payment, ct);
        }
        else if (payment.Fail(notice.Reason ?? "declined", clock.GetUtcNow()))
        {
            (await store.FindAccountAsync(payment.PayerId, ct))?.ReturnCredits(payment.CreditCents);
        }

        await store.SaveAsync(ct);
        return true;
    }

    /// <summary>catalog.dataset-events DatasetReady: the uploader and the reviewer earn 1 cent per unit, once per dataset.</summary>
    public async Task DatasetApprovedAsync(Guid datasetId, Guid ownerId, int labeledPhotos, Guid? reviewerId, int verifiedBoxes, DateTimeOffset at, CancellationToken ct)
    {
        var prices = await store.SettingsAsync(ct);
        await EarnAsync(datasetId, ownerId, ContributionKind.LabeledPhotos, labeledPhotos, at, prices, ct);
        if (reviewerId is { } reviewer)
        {
            await EarnAsync(datasetId, reviewer, ContributionKind.VerifiedBoxes, verifiedBoxes, at, prices, ct);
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

    public async Task<BillingSettings> ChangeSettingsAsync(Caller caller, long deviceCents, long monthlyCents, int trialDays, CancellationToken ct)
    {
        if (!caller.IsAdmin)
        {
            throw new ForbiddenException("Only an admin can change prices.");
        }

        var settings = await store.SettingsAsync(ct);
        settings.Change(deviceCents, monthlyCents, trialDays);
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
        return new CheckoutResult(payment, provider.Checkout(payment, description));
    }

    private async Task SucceededAsync(Payment payment, CancellationToken ct)
    {
        if (!payment.Succeed(clock.GetUtcNow()))
        {
            return;
        }

        var beneficiary = await store.FindAccountAsync(payment.BeneficiaryId, ct);
        if (beneficiary is not null)
        {
            Apply(payment, beneficiary);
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
