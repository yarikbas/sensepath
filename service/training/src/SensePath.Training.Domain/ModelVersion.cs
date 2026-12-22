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

    public IReadOnlyList<string> Labels { get; private set; } = [];

    public ModelMetrics Metrics { get; private set; } = null!;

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

    internal static ModelVersion Create(TrainingJob job, int version, ModelMetrics metrics, string onnxKey, string? blobKey, string datasetName, DateTimeOffset now) => new()
    {
        Id = Guid.CreateVersion7(now),
        JobId = job.Id,
        DatasetId = job.DatasetId,
        OwnerId = job.OwnerId,
        DatasetName = datasetName,
        Version = version,
        Labels = [.. job.Labels],
        Metrics = metrics,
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

    /// <returns><c>false</c> when nothing changed.</returns>
    public bool Share(bool shared, DateTimeOffset now)
    {
        if (IsShared == shared)
        {
            return false;
        }

        SharedAt = shared ? now : null;
        return true;
    }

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
