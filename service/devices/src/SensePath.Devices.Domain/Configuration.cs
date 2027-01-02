using System.Text.RegularExpressions;

namespace SensePath.Devices.Domain;

/// <summary>An own thing of the person in a configuration and the class it belongs to.</summary>
public sealed record ConfigurationItem(Guid ItemId, string ClassKey);

/// <summary>What the cloud teaches the model of a configuration.</summary>
/// <param name="Things">Class keys that the ready model does not know.</param>
/// <param name="FinishedAt"><c>null</c> while the model is still learning.</param>
public sealed record ConfigurationTraining(IReadOnlyList<string> Things, DateTimeOffset ExpectedAt, DateTimeOffset? FinishedAt);

/// <summary>
/// What the wearable of one person recognises, under a name they gave: a ready model, the things of the catalogue
/// and the person's own ones. A person may have several and load one of them onto the device.
/// </summary>
public sealed partial class Configuration
{
    public const int MaxNameLength = 60;
    public const int MaxItems = 50;

    private Configuration()
    {
    }

    public Guid Id { get; private set; }

    public Guid OwnerId { get; private set; }

    public string Name { get; private set; } = string.Empty;

    public Guid ModelId { get; private set; }

    /// <summary>Class keys of the catalogue. The model may not know some of them yet.</summary>
    public IReadOnlyList<string> Things { get; private set; } = [];

    public IReadOnlyList<ConfigurationItem> Items { get; private set; } = [];

    /// <summary>
    /// Grows when a device has to get the configuration again: another model or other things. A page tells by it what a
    /// device has from what is saved here.
    /// </summary>
    public int Revision { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Changes with every change, also of the name: a page that saves tells by it what it has changed.</summary>
    public DateTimeOffset UpdatedAt { get; private set; }

    public ConfigurationTraining? Training { get; private set; }

    /// <summary>When the running training is due; <c>null</c> when none runs.</summary>
    public DateTimeOffset? TrainingDueAt { get; private set; }

    /// <summary>What the model has learned since the configuration was made.</summary>
    public IReadOnlyList<string> Learned { get; private set; } = [];

    public static Configuration Create(
        Guid ownerId, string name, PublishedModel model, IReadOnlyList<string> things, IReadOnlyList<ConfigurationItem> items, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(model);
        now = Stored(now);
        return new Configuration
        {
            Id = Guid.CreateVersion7(now),
            OwnerId = ownerId,
            Name = ValidName(name),
            ModelId = model.ModelId,
            Things = ValidThings(things, items),
            Items = [.. items],
            Revision = 1,
            CreatedAt = now,
            UpdatedAt = now,
        };
    }

    public void Change(string name, PublishedModel model, IReadOnlyList<string> things, IReadOnlyList<ConfigurationItem> items, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(model);
        var (newName, newThings) = (ValidName(name), ValidThings(things, items));
        if (newName != Name)
        {
            (Name, UpdatedAt) = (newName, Stored(now));
        }

        // The order in which things were added means nothing.
        if (model.ModelId == ModelId && newThings.ToHashSet().SetEquals(Things) && items.ToHashSet().SetEquals(Items))
        {
            return;
        }

        if (model.ModelId != ModelId)
        {
            (ModelId, Learned) = (model.ModelId, []);
            EndTraining();
        }

        (Things, Items) = (newThings, [.. items]);
        Changed(now);
    }

    /// <summary>Class keys of the things that a device cannot look for with this model, however long it has pretended to learn them.</summary>
    public IReadOnlyList<string> UnknownTo(PublishedModel model)
    {
        ArgumentNullException.ThrowIfNull(model);
        return [.. Classes.Except(model.Labels)];
    }

    /// <summary>Class keys the model neither knows nor is learning.</summary>
    public IReadOnlyList<string> ToLearn(PublishedModel model)
    {
        ArgumentNullException.ThrowIfNull(model);
        return [.. UnknownTo(model).Except(Learned).Except(Training is { FinishedAt: null } running ? running.Things : [])];
    }

    /// <summary>What was being learned is learned together with the new things.</summary>
    public void StartTraining(IReadOnlyList<string> things, DateTimeOffset expectedAt)
    {
        var all = Training is { FinishedAt: null } running ? [.. running.Things.Union(things)] : things;
        (Training, TrainingDueAt) = (new ConfigurationTraining(all, expectedAt, null), expectedAt);
    }

    /// <returns><c>false</c> when no training runs or it is not due yet.</returns>
    public bool FinishTraining(DateTimeOffset now)
    {
        if (Training is not { FinishedAt: null } running || now < running.ExpectedAt)
        {
            return false;
        }

        (Training, TrainingDueAt, Learned) = (running with { FinishedAt = now }, null, [.. Learned.Union(running.Things)]);
        return true;
    }

    /// <summary>The person has deleted an own thing for good.</summary>
    /// <returns><c>false</c> when it is not here.</returns>
    public bool Forget(Guid itemId, DateTimeOffset now)
    {
        if (Items.All(i => i.ItemId != itemId))
        {
            return false;
        }

        Items = [.. Items.Where(i => i.ItemId != itemId)];
        Changed(now);
        return true;
    }

    /// <summary>
    /// Photos of a thing the person wanted are in the catalogue now: it is a thing of the catalogue here too, with what
    /// the model has learned of it.
    /// </summary>
    /// <returns><c>false</c> when it is not here.</returns>
    public bool TakeFromCatalogue(Guid itemId, string classKey, DateTimeOffset now)
    {
        if (Items.FirstOrDefault(i => i.ItemId == itemId) is not { } wanted)
        {
            return false;
        }

        IReadOnlyList<string> Renamed(IReadOnlyList<string> keys) => [.. keys.Select(k => k == wanted.ClassKey ? classKey : k).Distinct()];
        (Things, Learned) = ([.. Things.Union([classKey])], Renamed(Learned));
        Items = [.. Items.Where(i => i.ItemId != itemId)];
        Training = Training is { } t ? t with { Things = Renamed(t.Things) } : null;
        Changed(now);
        return true;
    }

    /// <summary>The settings of the device with the classes it calls out.</summary>
    /// <param name="itemClasses">Classes of the own things that go to the device.</param>
    public DeviceSettings Settings(DeviceSettings settings, PublishedModel model, IReadOnlyCollection<string> itemClasses)
    {
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(model);
        var known = Things.Union(itemClasses).Intersect(model.Labels).ToList();
        if (known.Count == 0)
        {
            throw new DomainException("NothingKnown", "The model does not know anything of this configuration yet.");
        }

        // For the device an empty list means every class.
        return settings with { ActiveClasses = known.Count == model.Labels.Count ? [] : known };
    }

    private IEnumerable<string> Classes => Things.Union(Items.Select(i => i.ClassKey));

    private void Changed(DateTimeOffset now)
    {
        Revision++;
        UpdatedAt = Stored(now);
        if (Training is { FinishedAt: null } running && !running.Things.Any(Classes.Contains))
        {
            EndTraining();
        }
    }

    /// <summary>The database keeps microseconds, and a page sends back the time it was given.</summary>
    private static DateTimeOffset Stored(DateTimeOffset now) => new(now.Ticks - (now.Ticks % TimeSpan.TicksPerMicrosecond), now.Offset);

    private void EndTraining() => (Training, TrainingDueAt) = (null, null);

    private static string ValidName(string name)
    {
        var trimmed = name?.Trim() ?? string.Empty;
        return trimmed.Length is > 0 and <= MaxNameLength
            ? trimmed
            : throw new DomainException("InvalidConfigurationName", $"A configuration needs a name of up to {MaxNameLength} characters.");
    }

    private static IReadOnlyList<string> ValidThings(IReadOnlyList<string> things, IReadOnlyList<ConfigurationItem> items)
    {
        if (things is null || items is null || things.Count > DeviceSettings.MaxActiveClasses || items.Count > MaxItems
            || things.Distinct(StringComparer.Ordinal).Count() != things.Count
            || items.DistinctBy(i => i.ItemId).Count() != items.Count
            || !things.Concat(items.Select(i => i.ClassKey)).All(k => k is { Length: <= 50 } && KeyPattern().IsMatch(k)))
        {
            throw new DomainException("InvalidThings", "Class keys are lowercase slugs, and nothing is in a configuration twice.");
        }

        return things.Count + items.Count > 0
            ? [.. things]
            : throw new DomainException("NothingInConfiguration", "A configuration needs at least one thing.");
    }

    [GeneratedRegex("^[a-z0-9]+(-[a-z0-9]+)*$")]
    private static partial Regex KeyPattern();
}
