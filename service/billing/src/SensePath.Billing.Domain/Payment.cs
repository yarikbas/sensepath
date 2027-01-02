namespace SensePath.Billing.Domain;

public enum PaymentKind
{
    /// <summary>The site does not sell devices any more; earlier payments are still in the history.</summary>
    Device,
    Subscription,
}

public enum PaymentStatus
{
    Pending,
    Succeeded,
    Failed,
    Refunded,
}

/// <summary>Why a payment did not go through: stable words the web app translates.</summary>
public static class PaymentFailure
{
    /// <summary>The bank or the person said no.</summary>
    public const string Declined = "declined";

    /// <summary>Another sum or currency was paid.</summary>
    public const string WrongSum = "wrongSum";

    /// <summary>The provider did not open a page to pay on.</summary>
    public const string PageFailed = "pageFailed";

    /// <summary>Nobody paid within <see cref="Payment.PayWithin"/>.</summary>
    public const string NotPaid = "notPaid";

    /// <summary>The payer changed their mind.</summary>
    public const string Cancelled = "cancelled";
}

/// <summary>
/// One checkout. The payer may pay for someone else (a foundation sponsoring a user); the
/// payer's credits lower a subscription price by up to 100%. The provider's answer is applied once.
/// </summary>
public sealed class Payment
{
    public const int MaxMonths = 12;
    public const int MaxReasonLength = 300;
    public const int MaxReferenceLength = 250;

    /// <summary>After this an unpaid checkout counts as abandoned and its discount goes back to the payer.</summary>
    public static readonly TimeSpan PayWithin = TimeSpan.FromDays(1);

    private Payment()
    {
    }

    public Guid Id { get; private set; }

    public Guid PayerId { get; private set; }

    public Guid BeneficiaryId { get; private set; }

    public PaymentKind Kind { get; private set; }

    public int Months { get; private set; }

    public long PriceCents { get; private set; }

    public long CreditCents { get; private set; }

    /// <summary>What the payment provider charges: price minus credits.</summary>
    public long AmountCents { get; private set; }

    public string Currency { get; private set; } = BillingSettings.DefaultCurrency;

    public PaymentStatus Status { get; private set; }

    /// <summary>One of <see cref="PaymentFailure"/>.</summary>
    public string? FailureReason { get; private set; }

    /// <summary>What the payer got back so far; the whole amount once the payment is refunded.</summary>
    public long RefundedCents { get; private set; }

    /// <summary>The checkout as the provider calls it, to ask about it or to close it; null when it has no such name.</summary>
    public string? ProviderReference { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset? CompletedAt { get; private set; }

    public bool IsSponsored => PayerId != BeneficiaryId;

    private static long MaxCredits(int months, BillingSettings prices)
    {
        ArgumentNullException.ThrowIfNull(prices);
        return months * prices.MonthlyCents;
    }

    /// <summary>How much of <paramref name="balance"/> to spend: as much as possible, but the rest is either nothing or a sum the provider can charge.</summary>
    public static long CreditsToUse(int months, BillingSettings prices, long balance, long minimumCharge)
    {
        var price = MaxCredits(months, prices);
        var credits = Math.Min(balance, price);
        var rest = price - credits;
        return rest > 0 && rest < minimumCharge ? Math.Max(0, price - minimumCharge) : credits;
    }

    public static Payment Subscription(Guid payerId, Guid beneficiaryId, int months, BillingSettings prices, long creditCents, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(prices);
        if (months is < 1 or > MaxMonths)
        {
            throw new DomainException("InvalidMonths", $"A subscription is paid for 1 to {MaxMonths} months.");
        }

        var price = MaxCredits(months, prices);
        if (creditCents < 0 || creditCents > price)
        {
            throw new DomainException("TooManyCredits", "Credits can cover at most the whole price.");
        }

        return New(payerId, beneficiaryId, PaymentKind.Subscription, months, price, creditCents, prices.Currency, now);
    }

    /// <summary>The provider has opened its page.</summary>
    public void OpenedAs(string? reference) => ProviderReference = reference;

    /// <summary>A late success: the discount had been given back, and only a part of it was still there to take.</summary>
    public void DiscountTakenAgain(long cents) => CreditCents = cents;

    /// <summary>
    /// Returns false when the payment was already paid (providers resend callbacks). A failed or abandoned one may
    /// still succeed: the person tries a second card on the same bank page.
    /// </summary>
    public bool Succeed(DateTimeOffset now)
    {
        if (Status is not (PaymentStatus.Pending or PaymentStatus.Failed))
        {
            return false;
        }

        Status = PaymentStatus.Succeeded;
        FailureReason = null;
        CompletedAt = now;
        return true;
    }

    public bool Fail(string reason, DateTimeOffset now)
    {
        if (Status != PaymentStatus.Pending)
        {
            return false;
        }

        Status = PaymentStatus.Failed;
        FailureReason = reason.Length > MaxReasonLength ? reason[..MaxReasonLength] : reason;
        CompletedAt = now;
        return true;
    }

    /// <summary>The bank gave all the money back, and what the payment bought goes with it.</summary>
    public bool Refund(DateTimeOffset now)
    {
        if (Status != PaymentStatus.Succeeded)
        {
            return false;
        }

        Status = PaymentStatus.Refunded;
        RefundedCents = AmountCents;
        CompletedAt = now;
        return true;
    }

    /// <summary>The bank gave back a part of the money: the payment stands, and the books show how much is left of it.</summary>
    /// <param name="cents">Everything given back so far.</param>
    public void RefundPart(long cents)
    {
        if (Status == PaymentStatus.Succeeded)
        {
            RefundedCents = Math.Clamp(cents, RefundedCents, AmountCents);
        }
    }

    private static Payment New(Guid payer, Guid beneficiary, PaymentKind kind, int months, long price, long credits, string currency, DateTimeOffset now) => new()
    {
        Id = Guid.CreateVersion7(now),
        PayerId = payer,
        BeneficiaryId = beneficiary,
        Kind = kind,
        Months = months,
        PriceCents = price,
        CreditCents = credits,
        AmountCents = price - credits,
        Currency = currency,
        Status = PaymentStatus.Pending,
        CreatedAt = now,
    };
}
