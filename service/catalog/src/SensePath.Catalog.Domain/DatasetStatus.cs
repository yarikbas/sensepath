namespace SensePath.Catalog.Domain;

/// <summary>Life cycle: Draft → Labeling (Label Studio) → InReview (admin) → Ready (can train) or back.</summary>
public enum DatasetStatus
{
    Draft = 0,
    Labeling = 1,
    InReview = 2,
    Ready = 3,
}
