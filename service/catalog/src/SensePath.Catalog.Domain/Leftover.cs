namespace SensePath.Catalog.Domain;

public enum LeftoverKind
{
    /// <summary>An object in the images bucket.</summary>
    File = 0,

    LabelingProject = 1,
}

/// <summary>
/// Something outside the database that must go: files of a deleted photo, the labeling project of a deleted dataset.
/// The row is saved together with the deletion, so nothing is forgotten while storage or the labeling tool is down.
/// </summary>
public sealed class Leftover
{
    public const int MaxTargetLength = 220;

    private static readonly TimeSpan RetryDelay = TimeSpan.FromMinutes(10);

    private Leftover()
    {
    }

    public Guid Id { get; private set; }

    public LeftoverKind Kind { get; private set; }

    /// <summary>Object key or project id.</summary>
    public string Target { get; private set; } = string.Empty;

    public DateTimeOffset NextTryAt { get; private set; }

    /// <summary>Until then the file may be stored again (its upload link still works), so it is deleted once more afterwards.</summary>
    public DateTimeOffset CanComeBackUntil { get; private set; }

    public static Leftover File(string key, DateTimeOffset now, DateTimeOffset? canComeBackUntil = null) => Create(LeftoverKind.File, key, now, canComeBackUntil ?? now);

    public static Leftover LabelingProject(string projectId, DateTimeOffset now) => Create(LeftoverKind.LabelingProject, projectId, now, now);

    /// <returns>When to delete it again, or <c>null</c> when it is gone for good.</returns>
    public DateTimeOffset? AfterDeletion(DateTimeOffset now) => CanComeBackUntil > now ? CanComeBackUntil : null;

    public static DateTimeOffset AfterFailure(DateTimeOffset now) => now + RetryDelay;

    private static Leftover Create(LeftoverKind kind, string target, DateTimeOffset now, DateTimeOffset canComeBackUntil) =>
        new() { Id = Guid.CreateVersion7(now), Kind = kind, Target = target, NextTryAt = now, CanComeBackUntil = canComeBackUntil };
}
