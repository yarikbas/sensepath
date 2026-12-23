namespace SensePath.Billing.Domain;

/// <summary>Prices and the trial length; one row an admin can change (decisions-log 11.8: trial 1 month, admin may change).</summary>
public sealed class BillingSettings
{
    public const string DefaultCurrency = "USD";
    public const int MaxTrialDays = 365;

    /// <summary>10 000 units: a slip of the finger must not reach the people who pay.</summary>
    public const long MaxPriceCents = 1_000_000;

    private BillingSettings()
    {
    }

    /// <summary>Always 1: the table has a single row.</summary>
    public int Id { get; private set; } = 1;

    public long DeviceCents { get; private set; }

    public long MonthlyCents { get; private set; }

    public int TrialDays { get; private set; }

    public string Currency { get; private set; } = DefaultCurrency;

    public static BillingSettings Default => new() { DeviceCents = 15_000, MonthlyCents = 500, TrialDays = 30 };

    public void Change(long deviceCents, long monthlyCents, int trialDays)
    {
        if (deviceCents is <= 0 or > MaxPriceCents || monthlyCents is <= 0 or > MaxPriceCents)
        {
            throw new DomainException("InvalidPrice", $"Prices must be above zero and at most {MaxPriceCents} cents.");
        }

        if (trialDays is < 0 or > MaxTrialDays)
        {
            throw new DomainException("InvalidTrial", $"The trial is 0 to {MaxTrialDays} days.");
        }

        DeviceCents = deviceCents;
        MonthlyCents = monthlyCents;
        TrialDays = trialDays;
    }
}
