namespace SensePath.Catalog.Domain;

/// <summary>Whom the licence of a photo tells to name, wherever the photo goes.</summary>
public sealed record PhotoCredit(string Source, string? Author, Uri Page, string License, Uri LicenseUrl)
{
    public const int MaxLength = 500;

    /// <summary>What a person's archive says about a photo. The site shows the addresses as links.</summary>
    public static PhotoCredit Checked(string source, string? author, Uri page, string license, Uri licenseUrl)
    {
        var texts = new[] { source, license }.All(t => !string.IsNullOrWhiteSpace(t) && t.Length <= MaxLength) && (author?.Length ?? 0) <= MaxLength;
        var links = new[] { page, licenseUrl }.All(u => u is { IsAbsoluteUri: true, Scheme: "https" or "http" } && u.OriginalString.Length <= MaxLength);
        return texts && links
            ? new PhotoCredit(source, author, page, license, licenseUrl)
            : throw new DomainException("InvalidCredit", "A credit needs a source, a licence and web addresses of both.");
    }
}
