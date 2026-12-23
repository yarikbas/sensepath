namespace SensePath.Training.Domain;

/// <summary>
/// A trained detector in the model registry. Versions count up per dataset. Only a published model
/// can go into device packages; an admin decides. Whether other people get it is up to the owner.
/// </summary>
public sealed class ModelVersion
{
    private ModelVersion()
    {
    }

    public Guid Id { get; private set; }

    public Guid JobId { get; private set; }

    public Guid DatasetId { get; private set; }

    public Guid OwnerId { get; private set; }

    public string DatasetName { get; private set; } = string.Empty;

    public int Version { get; private set; }

    /// <summary>What the owner calls the model.</summary>
    public string Name { get; private set; } = string.Empty;

    public ModelPurpose Purpose { get; private set; }

    /// <summary>The name the owner signed the model with when they shared it. Others see it only while it is shared.</summary>
    public string? Author { get; private set; }

    public IReadOnlyList<string> Labels { get; private set; } = [];

    public ModelMetrics Metrics { get; private set; } = null!;

    /// <summary><c>null</c> for models trained before the counts were kept, or without photos to check on.</summary>
    public ModelEvaluation? Evaluation { get; private set; }

    public string OnnxKey { get; private set; } = string.Empty;

    /// <summary>OAK (RVC2) blob; <c>null</c> when the worker could not compile one.</summary>
    public string? BlobKey { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset? PublishedAt { get; private set; }

    public bool IsPublished => PublishedAt is not null;

    /// <summary>When the owner agreed that everyone may use the model; until then only the owner may.</summary>
    public DateTimeOffset? SharedAt { get; private set; }

    public bool IsShared => SharedAt is not null;

    /// <summary>Trained on the ready-made dataset. It has no real owner to ask, so it is shared from the start.</summary>
    public bool IsStarter { get; private set; }

    internal static ModelVersion Create(TrainingJob job, int version, ModelMetrics metrics, ModelEvaluation? evaluation, string onnxKey, string? blobKey, string datasetName, DateTimeOffset now) => new()
    {
        Id = Guid.CreateVersion7(now),
        JobId = job.Id,
        DatasetId = job.DatasetId,
        OwnerId = job.OwnerId,
        DatasetName = datasetName,
        Version = version,
        Name = job.ModelName,
        Purpose = job.Purpose,
        Labels = [.. job.Labels],
        Metrics = metrics,
        Evaluation = evaluation,
        OnnxKey = onnxKey,
        BlobKey = string.IsNullOrEmpty(blobKey) ? null : blobKey,
        CreatedAt = now,
        IsStarter = job.IsStarter,
        SharedAt = job.IsStarter ? now : null,
    };

    /// <returns><c>false</c> when it was already published.</returns>
    public bool Publish(DateTimeOffset now)
    {
        if (IsPublished)
        {
            return false;
        }

        PublishedAt = now;
        return true;
    }

    /// <summary>
    /// Everyone may use the model from now on. Sharing is the moment a person's name becomes public, so they sign the
    /// model here and not earlier; without <paramref name="author"/> the signature given before stays.
    /// </summary>
    /// <returns><c>false</c> when nothing changed.</returns>
    public bool Share(string? author, DateTimeOffset now)
    {
        var signed = author is null
            ? Author ?? throw new DomainException("AuthorRequired", "Sign the model before sharing it.")
            : ModelCard.Author(author);
        if (IsShared && signed == Author)
        {
            return false;
        }

        Author = signed;
        SharedAt ??= now;
        return true;
    }

    /// <returns><c>false</c> when nothing changed.</returns>
    public bool Unshare()
    {
        if (!IsShared)
        {
            return false;
        }

        SharedAt = null;
        return true;
    }

    /// <returns><c>false</c> when nothing changed.</returns>
    public bool Rename(string? name, ModelPurpose purpose)
    {
        var clean = ModelCard.Name(name);
        if (clean == Name && purpose == Purpose)
        {
            return false;
        }

        (Name, Purpose) = (clean, purpose);
        return true;
    }

    /// <summary>The same model was measured in more detail.</summary>
    public void Measured(ModelMetrics metrics, ModelEvaluation evaluation) => (Metrics, Evaluation) = (metrics.With(evaluation), evaluation.Validate(Labels));

    public bool Unpublish()
    {
        if (!IsPublished)
        {
            return false;
        }

        PublishedAt = null;
        return true;
    }
}
