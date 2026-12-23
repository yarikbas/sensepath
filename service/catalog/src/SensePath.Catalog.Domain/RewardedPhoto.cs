namespace SensePath.Catalog.Domain;

/// <summary>
/// The fingerprint of a photo from an approved dataset that its owner deleted. The picture is gone; the fingerprint
/// stays until the account goes, so that the same photo does not earn a discount again.
/// </summary>
public sealed record RewardedPhoto(Guid OwnerId, ulong Hash);
