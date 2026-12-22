namespace SensePath.Training.Domain;

/// <summary>
/// What training knows about a reviewed dataset, copied from catalog's <c>DatasetReady</c> event
/// (training never reads catalog's database).
/// </summary>
public sealed class TrainableDataset
{
    private TrainableDataset()
    {
    }

    public Guid DatasetId { get; private set; }

    public Guid OwnerId { get; private set; }

    public string Name { get; private set; } = string.Empty;

    /// <summary>Class keys in label order.</summary>
    public IReadOnlyList<string> Labels { get; private set; } = [];

    public int ImageCount { get; private set; }

    public int AnnotationCount { get; private set; }

    public string Bucket { get; private set; } = string.Empty;

    public string ManifestKey { get; private set; } = string.Empty;

    public DateTimeOffset ReadyAt { get; private set; }

    /// <summary>The ready-made dataset that comes with the service: admins train it, its models are for everyone.</summary>
    public bool IsStarter { get; private set; }

    public static TrainableDataset FromReady(Guid datasetId, Guid ownerId, string name, IReadOnlyList<string> labels, int images, int annotations, string bucket, string manifestKey, DateTimeOffset readyAt, bool isStarter = false)
    {
        var dataset = new TrainableDataset { DatasetId = datasetId, OwnerId = ownerId, IsStarter = isStarter };
        dataset.Update(name, labels, images, annotations, bucket, manifestKey, readyAt);
        return dataset;
    }

    public void Update(string name, IReadOnlyList<string> labels, int images, int annotations, string bucket, string manifestKey, DateTimeOffset readyAt)
    {
        Name = name;
        Labels = [.. labels];
        ImageCount = images;
        AnnotationCount = annotations;
        Bucket = bucket;
        ManifestKey = manifestKey;
        ReadyAt = readyAt;
    }
}
