namespace SensePath.Training.Domain;

/// <summary>
/// A trained detector in the model registry. Versions count up per dataset. Only a published model can go into device
/// packages. The owner releases a model that is good enough; an admin can take any model off the list or put it back.
/// </summary>
public sealed class ModelVersion
{
    public const double MinPrecision = 0.7;
    public const double MinRecall = 0.5;
    public const int MaxReasonLength = 300;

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

    /// <summary>Why an admin took the model off the list. Until an admin puts it back, the owner cannot release it.</summary>
    public string? TakenDownReason { get; private set; }

    /// <summary>When the owner agreed that everyone may use the model; until then only the owner may.</summary>
    public DateTimeOffset? SharedAt { get; private set; }

    public bool IsShared => SharedAt is not null;

    /// <summary>Trained on the ready-made dataset. It has no real owner to ask, so it is shared from the start.</summary>
    public bool IsStarter { get; private set; }

    /// <summary>Other people have the model, or had it until an admin took it down.</summary>
    public bool ConcernsAdmin => IsPublished || IsStarter || TakenDownReason is not null;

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

    /// <summary>
    /// An admin puts the model on the list, or back there. Whether other people may have it is up to its owner: one
    /// that the owner has withdrawn is only free to be released again.
    /// </summary>
    /// <returns><c>false</c> when nothing changed.</returns>
    public bool Publish(DateTimeOffset now)
    {
        if (IsPublished)
        {
            return false;
        }

        if (!IsShared)
        {
            TakenDownReason = TakenDownReason is null ? throw new DomainException("NotShared", "The owner has not given the model to other people.") : null;
            return true;
        }

        RequireQuality();
        (PublishedAt, TakenDownReason) = (now, null);
        return true;
    }

    /// <summary>
    /// Enough to give the model to other people: it was checked on photos it had not learned from, at least 7 of 10
    /// things it names are right, and it finds at least half of what is there.
    /// </summary>
    public bool IsGoodEnough => Evaluation is { Photos: > 0, Precision: >= MinPrecision, Recall: >= MinRecall };

    /// <summary>
    /// The owner gives the model to everyone; the measured quality decides, nobody has to approve it. This is the moment
    /// a person's name becomes public, so they sign the model here and not earlier; without <paramref name="author"/> the
    /// signature given before stays.
    /// </summary>
    /// <returns><c>false</c> when nothing changed.</returns>
    public bool Release(string? author, DateTimeOffset now)
    {
        if (TakenDownReason is not null)
        {
            throw new DomainException("TakenDown", "An admin took the model off the list.");
        }

        RequireQuality();
        var signed = author is null
            ? Author ?? throw new DomainException("AuthorRequired", "Sign the model before releasing it.")
            : ModelCard.Author(author);
        if (IsShared && IsPublished && signed == Author)
        {
            return false;
        }

        Author = signed;
        SharedAt ??= now;
        PublishedAt ??= now;
        return true;
    }

    /// <summary>The model of a release was measured before the release, so nobody is asked again.</summary>
    public void PublishShipped(DateTimeOffset now) => PublishedAt = now;

    private void RequireQuality()
    {
        if (!IsGoodEnough)
        {
            throw new DomainException("QualityTooLow", "The model is wrong or misses things too often to be given to other people.");
        }
    }

    /// <summary>Nobody can choose the model any more, until it is released again.</summary>
    /// <returns><c>false</c> when nothing changed.</returns>
    public bool Withdraw()
    {
        if (!IsShared && !IsPublished)
        {
            return false;
        }

        (SharedAt, PublishedAt) = (null, null);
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

    /// <summary>An admin takes the model away from everybody but its owner, who reads the reason.</summary>
    /// <returns><c>false</c> when nobody else had it.</returns>
    public bool TakeDown(string? reason)
    {
        var words = reason?.Trim();
        if (string.IsNullOrEmpty(words) || words.Length > MaxReasonLength)
        {
            throw new DomainException("InvalidReason", $"Say why, in at most {MaxReasonLength} characters.");
        }

        if (!IsPublished)
        {
            return false;
        }

        (PublishedAt, TakenDownReason) = (null, words);
        return true;
    }
}
