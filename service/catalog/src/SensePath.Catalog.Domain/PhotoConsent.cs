namespace SensePath.Catalog.Domain;

/// <summary>When a person agreed that the photos they upload are stored, cleaned and shown to the people who label and review them.</summary>
public sealed record PhotoConsent(Guid UserId, DateTimeOffset GivenAt);
