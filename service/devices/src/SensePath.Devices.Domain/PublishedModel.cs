namespace SensePath.Devices.Domain;

/// <summary>A model an admin published (copied from training.model-events). Only these go into packages.</summary>
public sealed class PublishedModel
{
    private const string GeneralPurpose = "General";

    private PublishedModel()
    {
    }

    public Guid ModelId { get; private set; }

    public Guid DatasetId { get; private set; }

    public Guid OwnerId { get; private set; }

    public int Version { get; private set; }

    public IReadOnlyList<string> Labels { get; private set; } = [];

    /// <summary>What the owner calls the model; empty for models published before models had names.</summary>
    public string Name { get; private set; } = string.Empty;

    /// <summary>What the model is for, one of training's <c>ModelPurpose</c>.</summary>
    public string Purpose { get; private set; } = GeneralPurpose;

    /// <summary>The name its owner signed the model with; only for shared models.</summary>
    public string? Author { get; private set; }

    /// <summary>How the model did on photos; <c>null</c> when nobody counted.</summary>
    public ModelQuality? Quality { get; private set; }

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
        Guid modelId, Guid datasetId, Guid ownerId, int version, IReadOnlyList<string> labels, string onnxKey, string? blobKey, double map50, DateTimeOffset publishedAt, bool shared, bool starter = false,
        string? name = null, string? purpose = null, string? author = null, ModelQuality? quality = null) => new()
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
            Name = name ?? string.Empty,
            Purpose = string.IsNullOrEmpty(purpose) ? GeneralPurpose : purpose,
            Author = string.IsNullOrEmpty(author) ? null : author,
            Quality = quality,
        };

    /// <summary>The name with the version, e.g. "Kitchen (v3)"; without a name the first labels: "uah-100, uah-500 (v3)".</summary>
    public string DisplayName => $"{(Name.Length > 0 ? Name : FirstLabels)} (v{Version})";

    private string FirstLabels => $"{string.Join(", ", Labels.Take(3))}{(Labels.Count > 3 ? ", …" : string.Empty)}";
}

/// <summary>What a person who picks a model may want to know, as counts: a page says "finds 8 of 11".</summary>
/// <param name="Photos">Photos the model was checked on; it did not learn from them.</param>
public sealed record ModelQuality(int Photos, IReadOnlyList<ItemQuality> Items);

/// <param name="Objects">Objects of the class on the photos.</param>
/// <param name="Found">How many of them the model found.</param>
/// <param name="Named">How many times the model named the class, rightly or not.</param>
public sealed record ItemQuality(string Label, int Objects, int Found, int Named);
