namespace SensePath.Billing.Domain;

public enum SubscriptionStatus
{
    Trial,
    Active,
    Expired,
}

/// <summary>
/// One user's billing state: the free trial, the paid period, the earned discount (credits)
/// and whether they bought a device. Opened when identity announces a new user.
/// </summary>
public sealed class Account
{
    private Account()
    {
    }

    public Guid UserId { get; private set; }

    /// <summary>Lets a sponsor find the person to pay for (copied from identity.user-events).</summary>
    public string Email { get; private set; } = string.Empty;

    public DateTimeOffset OpenedAt { get; private set; }

    public DateTimeOffset TrialEndsAt { get; private set; }

    public DateTimeOffset? PaidUntil { get; private set; }

    /// <summary>Discount earned by uploading labelled photos and verifying annotations (US cents).</summary>
    public long CreditCents { get; private set; }

    public bool OwnsDevice { get; private set; }

    /// <summary>The later of the trial end and the paid period end.</summary>
    public DateTimeOffset ActiveUntil => PaidUntil is { } paid && paid > TrialEndsAt ? paid : TrialEndsAt;

    public static Account Open(Guid userId, string email, DateTimeOffset now, int trialDays) => new()
    {
        UserId = userId,
        Email = email.Trim().ToLowerInvariant(),
        OpenedAt = now,
        TrialEndsAt = now.AddDays(trialDays),
    };

    public SubscriptionStatus StatusAt(DateTimeOffset now) =>
        PaidUntil > now ? SubscriptionStatus.Active
        : TrialEndsAt > now ? SubscriptionStatus.Trial
        : SubscriptionStatus.Expired;

    public bool IsActiveAt(DateTimeOffset now) => StatusAt(now) != SubscriptionStatus.Expired;

    /// <summary>Paid months follow whatever is still running (trial or earlier payment), so nothing is lost.</summary>
    public void Extend(int months, DateTimeOffset now)
    {
        var start = ActiveUntil > now ? ActiveUntil : now;
        PaidUntil = start.AddMonths(months);
    }

    public void BuyDevice() => OwnsDevice = true;

    /// <summary>For an account opened before its registration event arrived.</summary>
    public void SetEmail(string email) => Email = email.Trim().ToLowerInvariant();

    public void Earn(long cents)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(cents);
        CreditCents += cents;
    }

    /// <summary>Takes up to <paramref name="maxCents"/> of the credits; returns how many were taken.</summary>
    public long TakeCredits(long maxCents)
    {
        var taken = Math.Clamp(maxCents, 0, CreditCents);
        CreditCents -= taken;
        return taken;
    }

    /// <summary>Gives back credits reserved for a payment that failed.</summary>
    public void ReturnCredits(long cents) => Earn(cents);
}
