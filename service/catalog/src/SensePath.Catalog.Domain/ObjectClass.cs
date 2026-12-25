using System.Text.RegularExpressions;

namespace SensePath.Catalog.Domain;

/// <summary>
/// Something the device can recognise, e.g. "keys" or "500 UAH". Library classes (no owner)
/// come with the photos of the catalogue and are shared by everyone; personal classes belong to one user.
/// </summary>
public sealed partial class ObjectClass
{
    public const int MaxNameLength = 100;

    private ObjectClass()
    {
    }

    public Guid Id { get; private set; }

    /// <summary>Stable machine name (lowercase slug), used in model labels: <c>keys</c>, <c>uah-500</c>.</summary>
    public string Key { get; private set; } = string.Empty;

    /// <summary>Name shown and spoken to the user, in the user's language.</summary>
    public string Name { get; private set; } = string.Empty;

    /// <summary><c>null</c> for a library class.</summary>
    public Guid? OwnerId { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public bool IsLibrary => OwnerId is null;

    public static ObjectClass CreateLibrary(string key, string name, DateTimeOffset now) => Create(null, key, name, now);

    public static ObjectClass CreatePersonal(Guid ownerId, string key, string name, DateTimeOffset now) => Create(ownerId, key, name, now);

    public bool IsVisibleTo(Guid userId) => OwnerId is null || OwnerId == userId;

    public void Rename(string name)
    {
        if (IsLibrary)
        {
            throw new DomainException("LibraryClass", "Classes of the catalogue keep their names.");
        }

        Name = Text.Required(name, MaxNameLength, "InvalidName");
    }

    /// <summary>Photos of it were published in the catalogue: from now on everybody can choose it.</summary>
    public void Publish() => OwnerId = null;

    private static ObjectClass Create(Guid? ownerId, string key, string name, DateTimeOffset now)
    {
        if (key is null || key.Length > 50 || !KeyPattern().IsMatch(key))
        {
            throw new DomainException("InvalidClassKey", "Key must be a lowercase slug: letters a-z, digits and '-'.");
        }

        return new ObjectClass
        {
            Id = Guid.CreateVersion7(now),
            Key = key,
            Name = Text.Required(name, MaxNameLength, "InvalidName"),
            OwnerId = ownerId,
            CreatedAt = now,
        };
    }

    [GeneratedRegex("^[a-z0-9]+(-[a-z0-9]+)*$")]
    private static partial Regex KeyPattern();
}
