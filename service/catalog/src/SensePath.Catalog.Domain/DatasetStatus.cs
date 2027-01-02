namespace SensePath.Catalog.Domain;

/// <summary>Life cycle: Draft → Labeling (an annotator checks the photos and draws boxes) → Ready (can train), or back to Draft.</summary>
public enum DatasetStatus
{
    Draft = 0,
    Labeling = 1,
    Ready = 3,
}
