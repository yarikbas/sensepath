using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>Where a photo of a pack lies: a piece of an uncompressed archive, so that it can be fetched alone.</summary>
public sealed record PhotoPlace(string Archive, long Offset, int Length, string Sha256);

/// <summary>A photo of the ready-made dataset with its boxes and whom to credit for it (the licences require that).</summary>
public sealed record StarterPhoto(
    Guid Id, string File, IReadOnlyList<ManifestBox> Boxes, string Source, string? Author, Uri Page, string License, Uri LicenseUrl, PhotoPlace? Place = null)
{
    public PhotoCredit Credit => new(Source, Author, Page, License, LicenseUrl);
}

public sealed record StarterContent(Guid Id, string Name, string? Description, IReadOnlyList<ManifestClass> Classes, IReadOnlyList<StarterPhoto> Photos);

/// <summary>Port to the ready-made dataset that comes with a release (files next to the service).</summary>
public interface IStarterContent
{
    /// <summary><c>null</c> when this installation has none.</summary>
    StarterContent? Content { get; }

    Task<byte[]> ReadPhotoAsync(StarterPhoto photo, CancellationToken cancellationToken);
}

/// <summary>
/// Port to more things for the catalogue: packs of photos with boxes, too big to come with a release. Each pack becomes
/// a dataset of its own, like the ready-made one.
/// </summary>
public interface ICataloguePacks
{
    /// <summary>Empty when this installation has none.</summary>
    Task<IReadOnlyList<StarterContent>> AllAsync(CancellationToken cancellationToken);

    Task<byte[]> ReadPhotoAsync(StarterPhoto photo, CancellationToken cancellationToken);
}
