namespace SensePath.Billing.Domain;

public enum ContributionKind
{
    /// <summary>Photos the dataset owner uploaded that have at least one verified box.</summary>
    LabeledPhotos,

    /// <summary>Boxes an admin verified while approving a dataset.</summary>
    VerifiedBoxes,
}

/// <summary>
/// Credit earned once per dataset, person and kind (decisions-log 11.8: 1 US cent per unit, only after verification).
/// The unique key makes a resent approval harmless even if the inbox already forgot it.
/// </summary>
public sealed class Contribution
{
    public const long CentsPerUnit = 1;

    private Contribution()
    {
    }

    public Guid DatasetId { get; private set; }

    public Guid UserId { get; private set; }

    public ContributionKind Kind { get; private set; }

    public int Count { get; private set; }

    public long CreditCents { get; private set; }

    public DateTimeOffset EarnedAt { get; private set; }

    public static Contribution Earned(Guid datasetId, Guid userId, ContributionKind kind, int count, DateTimeOffset at)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(count);
        return new()
        {
            DatasetId = datasetId,
            UserId = userId,
            Kind = kind,
            Count = count,
            CreditCents = count * CentsPerUnit,
            EarnedAt = at,
        };
    }
}
