namespace SensePath.Catalog.Domain;

public enum ImageStatus
{
    /// <summary>Record created and an upload link issued; the file is not in storage yet.</summary>
    AwaitingUpload = 0,

    /// <summary>The file is in storage and was checked; media processing follows.</summary>
    Uploaded = 1,
}

/// <summary>
/// One photo of a dataset. The browser uploads the file straight to blob storage with a short-lived
/// link; the catalog stores only metadata and the object key.
/// </summary>
public sealed class DatasetImage
{
    public const long MaxSizeBytes = 15 * 1024 * 1024;
    public const int MaxFileNameLength = 200;

    private static readonly HashSet<string> AllowedContentTypes = new(StringComparer.OrdinalIgnoreCase) { "image/jpeg", "image/png", "image/webp" };

    private DatasetImage()
    {
    }

    public Guid Id { get; private set; }

    public Guid DatasetId { get; private set; }

    public Guid OwnerId { get; private set; }

    /// <summary>Key in the images bucket: <c>datasets/{datasetId}/{imageId}</c>. Never derived from user input.</summary>
    public string ObjectKey { get; private set; } = string.Empty;

    public string ContentType { get; private set; } = string.Empty;

    /// <summary>Original file name, for display only.</summary>
    public string? FileName { get; private set; }

    public long? SizeBytes { get; private set; }

    public ImageStatus Status { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset? UploadedAt { get; private set; }

    public static DatasetImage Start(Dataset dataset, string contentType, string? fileName, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        if (dataset.Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "Photos can be added only to a draft dataset.");
        }

        if (string.IsNullOrEmpty(contentType) || !AllowedContentTypes.Contains(contentType))
        {
            throw new DomainException("UnsupportedImageType", "Only JPEG, PNG and WebP photos are accepted.");
        }

        var id = Guid.CreateVersion7(now);
        return new DatasetImage
        {
            Id = id,
            DatasetId = dataset.Id,
            OwnerId = dataset.OwnerId,
            ObjectKey = $"datasets/{dataset.Id}/{id}",
            ContentType = contentType.ToLowerInvariant(),
            FileName = CleanFileName(fileName),
            Status = ImageStatus.AwaitingUpload,
            CreatedAt = now,
        };
    }

    public void MarkUploaded(long sizeBytes, DateTimeOffset now)
    {
        if (sizeBytes <= 0)
        {
            throw new DomainException("EmptyFile", "The uploaded file is empty.");
        }

        if (sizeBytes > MaxSizeBytes)
        {
            throw new DomainException("FileTooLarge", $"A photo can be at most {MaxSizeBytes / 1024 / 1024} MB.");
        }

        SizeBytes = sizeBytes;
        Status = ImageStatus.Uploaded;
        UploadedAt = now;
    }

    private static string? CleanFileName(string? fileName)
    {
        if (string.IsNullOrWhiteSpace(fileName))
        {
            return null;
        }

        var name = fileName.Replace('\\', '/').Split('/')[^1].Trim();
        return name.Length > MaxFileNameLength ? name[^MaxFileNameLength..] : name;
    }
}
