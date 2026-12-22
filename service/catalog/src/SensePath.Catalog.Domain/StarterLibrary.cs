namespace SensePath.Catalog.Domain;

/// <summary>
/// The ready-made dataset everyone may look at, copy and get models of. It belongs to nobody: its owner is an id no
/// account can have, so nobody edits or deletes it. Its classes are the library, so a library class always has photos.
/// </summary>
public static class StarterLibrary
{
    public static readonly Guid OwnerId = new("00000000-0000-4000-8000-5e45e9a70001");
}
