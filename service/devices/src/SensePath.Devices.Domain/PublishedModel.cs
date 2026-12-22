namespace SensePath.Devices.Domain;

/// <summary>A model an admin published (copied from training.model-events). Only these go into packages.</summary>
public sealed class PublishedModel
{
    private PublishedModel()
    {
    }

    public Guid ModelId { get; private set; }

    public Guid DatasetId { get; private set; }

    public Guid OwnerId { get; private set; }

    public int Version { get; private set; }

    public IReadOnlyList<string> Labels { get; private set; } = [];

    public string OnnxKey { get; private set; } = string.Empty;

    public string? BlobKey { get; private set; }

    public double Map50 { get; private set; }

    public DateTimeOffset PublishedAt { get; private set; }

    /// <summary>The owner agreed that everyone may use the model.</summary>
    public bool Shared { get; private set; }

    /// <summary>Trained on the ready-made dataset: the model a new user starts with.</summary>
    public bool Starter { get; private set; }

    public bool IsVisibleTo(Guid userId) => Shared || OwnerId == userId;

    public static PublishedModel From(
        Guid modelId, Guid datasetId, Guid ownerId, int version, IReadOnlyList<string> labels, string onnxKey, string? blobKey, double map50, DateTimeOffset publishedAt, bool shared, bool starter = false) => new()
        {
            ModelId = modelId,
            DatasetId = datasetId,
            OwnerId = ownerId,
            Version = version,
            Labels = labels,
            OnnxKey = onnxKey,
            BlobKey = string.IsNullOrEmpty(blobKey) ? null : blobKey,
            Map50 = map50,
            PublishedAt = publishedAt,
            Shared = shared,
            Starter = starter,
        };

    /// <summary>A label list as a short name, e.g. "uah-100, uah-500 (v3)".</summary>
    public string DisplayName => $"{string.Join(", ", Labels.Take(3))}{(Labels.Count > 3 ? ", …" : string.Empty)} (v{Version})";
}
