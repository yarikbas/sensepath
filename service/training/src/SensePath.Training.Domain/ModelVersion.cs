namespace SensePath.Training.Domain;

/// <summary>
/// A trained detector in the model registry. Versions count up per dataset. Only a published model
/// can go into device packages; an admin decides.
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
