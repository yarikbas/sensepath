namespace SensePath.Catalog.Domain;

public enum ImageStatus
{
    /// <summary>Record created and an upload link issued; the file is not in storage yet.</summary>
    AwaitingUpload = 0,

    /// <summary>The file is in storage and was checked; media is cleaning it.</summary>
    Uploaded = 1,

    /// <summary>media stored a clean copy (upright, no metadata, faces blurred) and a preview.</summary>
    Processed = 2,

    /// <summary>media could not use the file as a photo and deleted it.</summary>
    Rejected = 3,
}

public enum PhotoRejection
{
    Unreadable = 1,
    TooSmall = 2,
    TooLarge = 3,

    /// <summary>media gave no answer for a day.</summary>
    NotProcessed = 4,
}

/// <summary>What media reports about a cleaned photo.</summary>
public sealed record ProcessedPhoto(
    string CleanKey,
    string ContentType,
    long SizeBytes,
    int Width,
    int Height,
    string ThumbnailKey,
    ulong PerceptualHash,
    int FacesBlurred);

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

    /// <summary>Key of media's clean copy; the upload itself is deleted after processing.</summary>
    public string? CleanKey { get; private set; }

    public string? ThumbnailKey { get; private set; }

    public int? Width { get; private set; }

    public int? Height { get; private set; }

    /// <summary>64-bit difference hash from media; close hashes mean the photos look alike.</summary>
    public ulong? PerceptualHash { get; private set; }

    public int? FacesBlurred { get; private set; }

    public PhotoRejection? Rejection { get; private set; }

    public DateTimeOffset? ProcessedAt { get; private set; }

    /// <summary>The earlier photo of the same dataset that this one repeats, if any.</summary>
    public Guid? DuplicateOfId { get; private set; }

    /// <summary>
    /// The files belong to the ready-made dataset, this row only points at them. They stay when the row goes,
    /// because other people's copies point at them too.
    /// </summary>
    public bool SharesFiles { get; private set; }

    /// <summary>
    /// For ready-made photos. Kept here because a copy lives on after a release that has left the photo out.
    /// </summary>
    public PhotoCredit? Credit { get; private set; }

    /// <summary>Where the photo's file is now: the clean copy, the upload while processing, nothing if rejected.</summary>
    public string? StoredKey => Status switch
    {
        ImageStatus.Processed => CleanKey,
        ImageStatus.Rejected => null,
        _ => ObjectKey,
    };

    /// <summary>Every file that may exist for this photo (upload, clean copy, preview).</summary>
    public IReadOnlyList<string> AllKeys => [ObjectKey, $"{ObjectKey}.clean", $"{ObjectKey}.thumb"];

    /// <summary>
    /// Until then a file may appear again after it was deleted: the upload link works for a quarter of an hour, and an
    /// upload that began just before its end takes a while.
    /// </summary>
    public DateTimeOffset UploadCanComeBackUntil => CreatedAt.AddHours(1);

    /// <summary>Everything to delete from storage once the photo is gone.</summary>
    public IEnumerable<Leftover> Leftovers(DateTimeOffset now) => SharesFiles ? [] : AllKeys.Select(key => Leftover.File(key, now, UploadCanComeBackUntil));

    /// <summary>At most this many differing hash bits count as the same picture.</summary>
    public const int DuplicateDistance = 5;

    public static DatasetImage Start(Dataset dataset, string contentType, string? fileName, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        dataset.EnsureAcceptsPhotos();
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

    /// <summary>A photo that came with a release; media cleans it like any other.</summary>
    public static DatasetImage ForStarter(Dataset starter, Guid id, string fileName, long sizeBytes, PhotoCredit credit, DateTimeOffset now)
    {
        var image = Start(starter, "image/jpeg", fileName, now);
        image.Id = id;
        image.ObjectKey = StarterKey(starter.Id, id);
        image.SharesFiles = true;
        image.Credit = credit;
        image.MarkUploaded(sizeBytes, now);
        return image;
    }

    /// <summary>Where a photo of the ready-made dataset lies; every copy of the photo has the same key.</summary>
    public static string StarterKey(Guid starterId, Guid photoId) => $"datasets/{starterId}/{photoId}";

    /// <summary>For photos stored before credits were kept with them, and for photos that came with an archive.</summary>
    public void AddCredit(PhotoCredit credit) => Credit ??= credit;

    /// <summary>The same cleaned photo in a person's copy of the ready-made dataset.</summary>
    public static DatasetImage CopyStarter(DatasetImage source, Dataset copy, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(source);
        ArgumentNullException.ThrowIfNull(copy);
        if (source is not { SharesFiles: true, Status: ImageStatus.Processed })
        {
            throw new InvalidOperationException("Only cleaned photos of the ready-made dataset are copied this way.");
        }

        var image = (DatasetImage)source.MemberwiseClone();
        image.Id = Guid.CreateVersion7(now);
        image.DatasetId = copy.Id;
        image.OwnerId = copy.OwnerId;
        image.CreatedAt = now;
        image.DuplicateOfId = null;
        return image;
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

    /// <summary>Applies media's result. Returns false for a repeated or late result, which changes nothing.</summary>
    public bool MarkProcessed(ProcessedPhoto result, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(result);
        if (Status != ImageStatus.Uploaded)
        {
            return false;
        }

        CleanKey = result.CleanKey;
        ThumbnailKey = result.ThumbnailKey;
        ContentType = result.ContentType;
        SizeBytes = result.SizeBytes;
        Width = result.Width;
        Height = result.Height;
        PerceptualHash = result.PerceptualHash;
        FacesBlurred = result.FacesBlurred;
        Status = ImageStatus.Processed;
        ProcessedAt = now;
        return true;
    }

    public bool MarkRejected(PhotoRejection reason, DateTimeOffset now)
    {
        if (Status != ImageStatus.Uploaded)
        {
            return false;
        }

        Rejection = reason;
        Status = ImageStatus.Rejected;
        ProcessedAt = now;
        return true;
    }

    public static bool LooksAlike(ulong a, ulong b) => System.Numerics.BitOperations.PopCount(a ^ b) <= DuplicateDistance;

    /// <summary>Marks this photo as a copy of the earliest processed photo among <paramref name="others"/> that looks alike.</summary>
    public void FindOriginal(IEnumerable<DatasetImage> others)
    {
        ArgumentNullException.ThrowIfNull(others);
        if (PerceptualHash is not { } hash)
        {
            return;
        }

        DuplicateOfId = others
            .Where(o => o.Id != Id && o.PerceptualHash is { } h && LooksAlike(hash, h) && o.ProcessedAt < ProcessedAt)
            .OrderBy(o => o.ProcessedAt)
            .ThenBy(o => o.Id)
            .Select(o => (Guid?)o.Id)
            .FirstOrDefault();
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
