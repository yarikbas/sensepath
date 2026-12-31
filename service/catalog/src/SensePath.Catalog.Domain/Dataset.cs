namespace SensePath.Catalog.Domain;

public enum DatasetKind
{
    /// <summary>Photos are labelled with boxes and a detector is trained on them.</summary>
    Training = 0,

    /// <summary>
    /// "Мої ключі": photos of one particular object of one class. Not labelled or trained on; the
    /// device compares what the detector found with these photos to tell "my keys" from any keys.
    /// </summary>
    Personal = 1,

    /// <summary>
    /// Any thing of a kind the catalogue does not have ("парасоля"): its photos come from an open collection or
    /// from annotators, not from the person who asked for it.
    /// </summary>
    Wanted = 2,
}

/// <summary>A user's collection of labelled photos for a set of classes; the input for training a model.</summary>
public sealed class Dataset
{
    public const int MaxNameLength = 100;
    public const int MaxDescriptionLength = 1000;
    public const int MaxReviewNoteLength = 1000;

    /// <summary>Fewer reference photos match too few angles to tell one object from another.</summary>
    public const int MinPersonalPhotos = 3;

    private readonly List<DatasetClass> _classes = [];

    private Dataset()
    {
    }

    public Guid Id { get; private set; }

    public Guid OwnerId { get; private set; }

    public string Name { get; private set; } = string.Empty;

    public string? Description { get; private set; }

    public DatasetStatus Status { get; internal set; }

    public DatasetKind Kind { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset UpdatedAt { get; private set; }

    public IReadOnlyCollection<DatasetClass> Classes => _classes;

    /// <summary>The owner agreed that checked photos go to the catalogue, where everybody sees them. Asked at each sending.</summary>
    public bool PublishesPhotos { get; private set; }

    /// <summary>After the check these classes had no usable photo (their names); cleared when the dataset is sent again.</summary>
    public string? ReviewNote { get; private set; }

    /// <summary>The ready-made dataset (<see cref="StarterLibrary"/>).</summary>
    public bool IsStarter => OwnerId == StarterLibrary.OwnerId;

    /// <summary>The check left a class without photos, and the owner has not sent the dataset again yet.</summary>
    public bool IsReturned => Status == DatasetStatus.Draft && ReviewNote is not null;

    public IReadOnlyList<Guid> ClassIds => [.. _classes.Select(c => c.ClassId)];

    public static Dataset Create(Guid ownerId, string name, string? description, IEnumerable<ObjectClass> classes, DateTimeOffset now, DatasetKind kind = DatasetKind.Training)
    {
        var dataset = new Dataset { Id = Guid.CreateVersion7(now), OwnerId = ownerId, Status = DatasetStatus.Draft, CreatedAt = now, Kind = kind };
        dataset.Apply(name, description, classes, now);
        return dataset;
    }

    /// <summary>The ready-made dataset; a draft until its photos are cleaned.</summary>
    public static Dataset CreateStarter(Guid id, string name, string? description, IEnumerable<ObjectClass> classes, DateTimeOffset now)
    {
        var dataset = Create(StarterLibrary.OwnerId, name, description, classes, now);
        dataset.Id = id;
        return dataset;
    }

    /// <summary>A new release brought other photos, boxes or classes: a draft again until everything is in place.</summary>
    public void ReopenStarter(string name, string? description, IEnumerable<ObjectClass> classes, DateTimeOffset now)
    {
        EnsureStarter();
        Status = DatasetStatus.Draft;
        Apply(name, description, classes, now);
    }

    /// <summary>The boxes come with the photos and were checked before the release, so nobody reviews them here.</summary>
    public void MarkStarterReady(DateTimeOffset now)
    {
        EnsureStarter();
        Move(DatasetStatus.Draft, DatasetStatus.Ready, now);
    }

    public void Update(string name, string? description, IEnumerable<ObjectClass> classes, DateTimeOffset now)
    {
        if (Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "Only a draft dataset can be changed.");
        }

        Apply(name, description, classes, now);
    }

    /// <summary>
    /// Photos join only a draft: nobody reviews one that appears later. The date changes so that the save also checks
    /// the status, in case labeling started at the same moment.
    /// </summary>
    public void AddPhoto(DateTimeOffset now)
    {
        EnsureAcceptsPhotos();
        UpdatedAt = now;
    }

    public void EnsureAcceptsPhotos()
    {
        if (Kind == DatasetKind.Wanted)
        {
            throw new DomainException("PhotosAreCollected", "The photos of this thing are collected for the person.");
        }

        if (Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "Photos can be added only to a draft dataset.");
        }
    }

    /// <summary>Boxes drawn elsewhere come only into a draft: from then on an annotator changes them.</summary>
    public void AcceptLabels(DateTimeOffset now)
    {
        if (Kind != DatasetKind.Training)
        {
            throw new DomainException("PersonalItem", "A personal item is not labelled.");
        }

        if (Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "The dataset has been sent already.");
        }

        UpdatedAt = now;
    }

    /// <summary>The owner's photos go to an annotator.</summary>
    public void SendToCheck(bool publish, DateTimeOffset now)
    {
        EnsureCanBeSent();
        Move(DatasetStatus.Draft, DatasetStatus.Labeling, now);
        (ReviewNote, PublishesPhotos) = (null, publish);
    }

    /// <summary>Every photo is checked already: they all come from the catalogue or were accepted before.</summary>
    public void MarkReady(bool publish, DateTimeOffset now)
    {
        EnsureCanBeSent();
        Move(DatasetStatus.Draft, DatasetStatus.Ready, now);
        (ReviewNote, PublishesPhotos) = (null, publish);
    }

    public void EnsureCanBeSent()
    {
        if (Kind != DatasetKind.Training)
        {
            throw new DomainException("PersonalItem", "A personal item is not labelled; mark it ready instead.");
        }

        if (Status != DatasetStatus.Draft)
        {
            throw new DomainException("DatasetLocked", "The dataset has been sent already.");
        }

        if (_classes.Count == 0)
        {
            throw new DomainException("NoClasses", "Choose at least one class first.");
        }
    }

    /// <summary>Every photo is decided about. One decision per photo is enough.</summary>
    public void Approve(DateTimeOffset now) => Move(DatasetStatus.Labeling, DatasetStatus.Ready, now);

    /// <summary>Every photo is decided about, but nothing usable shows these classes: only the owner can add photos.</summary>
    public void Return(IReadOnlyList<string> emptyClasses, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(emptyClasses);
        Move(DatasetStatus.Labeling, DatasetStatus.Draft, now);
        var names = string.Join(", ", emptyClasses);
        ReviewNote = names.Length > MaxReviewNoteLength ? $"{names[..CutAt(names, MaxReviewNoteLength - 1)]}…" : names;
    }

    /// <summary>Never half an emoji: the database refuses such a text.</summary>
    private static int CutAt(string text, int most) => char.IsHighSurrogate(text[most - 1]) ? most - 1 : most;

    /// <summary>The owner wants to change a dataset that is being checked or is ready. Models made of it stay.</summary>
    public void Reopen(DateTimeOffset now)
    {
        if (Kind != DatasetKind.Training || Status == DatasetStatus.Draft)
        {
            throw new DomainException("WrongStatus", "Only a dataset that was sent can be reopened.");
        }

        Move(Status, DatasetStatus.Draft, now);
    }

    /// <summary>
    /// The annotator calls things by another name ("мобілка" is a phone). Only this dataset changes: the owner's other
    /// datasets keep their class.
    /// </summary>
    public void ReplaceClass(Guid classId, ObjectClass replacement, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(replacement);
        if (Status == DatasetStatus.Ready)
        {
            throw new DomainException("WrongStatus", "The dataset is checked already.");
        }

        if (!ClassIds.Contains(classId) || !replacement.IsVisibleTo(OwnerId))
        {
            throw new DomainException("ClassNotFound", "The class does not exist.");
        }

        _classes.RemoveAll(c => c.ClassId == classId);
        if (!ClassIds.Contains(replacement.Id))
        {
            _classes.Add(new DatasetClass(Id, replacement.Id));
        }

        UpdatedAt = now;
    }

    /// <summary>The catalogue has photos of what the person wanted: <paramref name="thing"/>, maybe under another name.</summary>
    public void MarkCollected(ObjectClass thing, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(thing);
        if (Kind != DatasetKind.Wanted || !thing.IsLibrary)
        {
            throw new InvalidOperationException("Only a wanted thing is found in the catalogue.");
        }

        Move(DatasetStatus.Draft, DatasetStatus.Ready, now);
        if (!ClassIds.Contains(thing.Id))
        {
            _classes.Clear();
            _classes.Add(new DatasetClass(Id, thing.Id));
        }
    }

    /// <summary>The personal item has enough cleaned photos; devices may use them as references.</summary>
    public void MarkPersonalReady(int photos, int processing, DateTimeOffset now)
    {
        EnsurePersonal();
        if (processing > 0)
        {
            throw new DomainException("PhotosProcessing", "Some photos are still being processed.");
        }

        if (photos < MinPersonalPhotos)
        {
            throw new DomainException("TooFewPhotos", $"Add at least {MinPersonalPhotos} photos of the item from different sides.");
        }

        Move(DatasetStatus.Draft, DatasetStatus.Ready, now);
    }

    /// <summary>Back to draft to add or remove photos; devices stop using the item until it is ready again.</summary>
    public void ReopenPersonal(DateTimeOffset now)
    {
        EnsurePersonal();
        Move(DatasetStatus.Ready, DatasetStatus.Draft, now);
    }

    private void EnsureStarter()
    {
        if (!IsStarter)
        {
            throw new InvalidOperationException("Only the ready-made dataset can do this.");
        }
    }

    private void EnsurePersonal()
    {
        if (Kind != DatasetKind.Personal)
        {
            throw new DomainException("NotPersonalItem", "This dataset is not a personal item.");
        }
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
        if (Kind != DatasetKind.Training && chosen.Count != 1)
        {
            throw new DomainException("PersonalItemNeedsOneClass", "A personal item belongs to exactly one class, e.g. keys.");
        }

        if (chosen.DistinctBy(c => c.Key).Count() < chosen.Count)
        {
            // Somebody published a class the owner has too. A model cannot tell two labels of one name apart.
            throw new DomainException("SameClassTwice", "Two of the classes are the same thing.");
        }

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
