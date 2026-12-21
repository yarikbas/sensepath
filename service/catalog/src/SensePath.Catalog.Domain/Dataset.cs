namespace SensePath.Catalog.Domain;

/// <summary>A user's collection of labelled photos for a set of classes; the input for training a model.</summary>
public sealed class Dataset
{
    public const int MaxNameLength = 100;
    public const int MaxDescriptionLength = 1000;
    public const int MaxReviewNoteLength = 1000;

    private readonly List<DatasetClass> _classes = [];

    private Dataset()
    {
    }

    public Guid Id { get; private set; }

    public Guid OwnerId { get; private set; }

    public string Name { get; private set; } = string.Empty;

    public string? Description { get; private set; }

    public DatasetStatus Status { get; internal set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset UpdatedAt { get; private set; }

    public IReadOnlyCollection<DatasetClass> Classes => _classes;

    /// <summary>The project in the labeling tool, once labeling has started.</summary>
    public string? LabelingProjectId { get; private set; }

    /// <summary>Why the admin sent the dataset back to labeling; cleared on approval.</summary>
    public string? ReviewNote { get; private set; }

    public IReadOnlyList<Guid> ClassIds => [.. _classes.Select(c => c.ClassId)];

    public static Dataset Create(Guid ownerId, string name, string? description, IEnumerable<ObjectClass> classes, DateTimeOffset now)
    {
        var dataset = new Dataset { Id = Guid.CreateVersion7(now), OwnerId = ownerId, Status = DatasetStatus.Draft, CreatedAt = now };
        dataset.Apply(name, description, classes, now);
        return dataset;
    }

    public void Update(string name, string? description, IEnumerable<ObjectClass> classes, DateTimeOffset now)
    {
        if (Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "Only a draft dataset can be changed.");
        }

        Apply(name, description, classes, now);
    }

    /// <summary>Checks before anything is created in the labeling tool.</summary>
    public void EnsureCanStartLabeling(int photos, int processing)
    {
        if (Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "Labeling has already started.");
        }

        if (_classes.Count == 0)
        {
            throw new DomainException("NoClasses", "Choose at least one class before labeling.");
        }

        if (processing > 0)
        {
            throw new DomainException("PhotosProcessing", "Some photos are still being processed.");
        }

        if (photos == 0)
        {
            throw new DomainException("NoPhotos", "Add at least one photo before labeling.");
        }
    }

    public void StartLabeling(string projectId, DateTimeOffset now)
    {
        Move(DatasetStatus.Draft, DatasetStatus.Labeling, now);
        LabelingProjectId = projectId;
    }

    public void SubmitForReview(DateTimeOffset now) => Move(DatasetStatus.Labeling, DatasetStatus.InReview, now);

    public void Approve(DateTimeOffset now)
    {
        Move(DatasetStatus.InReview, DatasetStatus.Ready, now);
        ReviewNote = null;
    }

    public void Reject(string note, DateTimeOffset now)
    {
        var reason = Text.Required(note, MaxReviewNoteLength, "InvalidNote");
        Move(DatasetStatus.InReview, DatasetStatus.Labeling, now);
        ReviewNote = reason;
    }

    private void Move(DatasetStatus from, DatasetStatus to, DateTimeOffset now)
    {
        if (Status != from)
        {
            throw new DomainException("WrongStatus", $"The dataset is {Status}, not {from}.");
        }

        Status = to;
        UpdatedAt = now;
    }

    private void Apply(string name, string? description, IEnumerable<ObjectClass> classes, DateTimeOffset now)
    {
        Name = Text.Required(name, MaxNameLength, "InvalidName");
        Description = Text.Optional(description, MaxDescriptionLength, "InvalidDescription");

        var chosen = classes.DistinctBy(c => c.Id).ToList();
        if (chosen.Any(c => !c.IsVisibleTo(OwnerId)))
        {
            throw new DomainException("ClassNotFound", "One of the classes does not exist.");
        }

        _classes.RemoveAll(existing => chosen.All(c => c.Id != existing.ClassId));
        foreach (var added in chosen.Where(c => _classes.All(existing => existing.ClassId != c.Id)))
        {
            _classes.Add(new DatasetClass(Id, added.Id));
        }

        UpdatedAt = now;
    }
}

/// <summary>Link between a dataset and one of its classes.</summary>
public sealed record DatasetClass(Guid DatasetId, Guid ClassId);
