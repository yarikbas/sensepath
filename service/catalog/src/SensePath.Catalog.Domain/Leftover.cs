namespace SensePath.Catalog.Domain;

/// <summary>
/// A file in the images bucket, or a folder of them, that must go, because its photo or dataset is deleted.
/// The row is saved together with the deletion, so nothing is forgotten while storage is down.
/// </summary>
public sealed class Leftover
{
    public const int MaxKeyLength = 220;

    private static readonly TimeSpan RetryDelay = TimeSpan.FromMinutes(10);

    private Leftover()
    {
    }

    public Guid Id { get; private set; }

    public string Key { get; private set; } = string.Empty;

    /// <summary>The key ends with a slash and stands for everything below it.</summary>
    public bool IsFolder => Key.EndsWith('/');

    public DateTimeOffset NextTryAt { get; private set; }

    /// <summary>Until then the file may be stored again (its upload link still works), so it is deleted once more afterwards.</summary>
    public DateTimeOffset CanComeBackUntil { get; private set; }

    public static Leftover Of(string key, DateTimeOffset now, DateTimeOffset? canComeBackUntil = null) =>
        new() { Id = Guid.CreateVersion7(now), Key = key, NextTryAt = now, CanComeBackUntil = canComeBackUntil ?? now };

    /// <returns>When to delete it again, or <c>null</c> when it is gone for good.</returns>
    public DateTimeOffset? AfterDeletion(DateTimeOffset now) => CanComeBackUntil > now ? CanComeBackUntil : null;

    public static DateTimeOffset AfterFailure(DateTimeOffset now) => now + RetryDelay;
}
