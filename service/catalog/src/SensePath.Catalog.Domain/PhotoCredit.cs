namespace SensePath.Catalog.Domain;

/// <summary>Whom the licence of a photo tells to name, wherever the photo goes.</summary>
public sealed record PhotoCredit(string Source, string? Author, Uri Page, string License, Uri LicenseUrl);
