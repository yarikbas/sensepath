using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>A photo of the ready-made dataset with its boxes and whom to credit for it (the licences require that).</summary>
public sealed record StarterPhoto(
    Guid Id, string File, IReadOnlyList<ManifestBox> Boxes, string Source, string? Author, Uri Page, string License, Uri LicenseUrl)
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
