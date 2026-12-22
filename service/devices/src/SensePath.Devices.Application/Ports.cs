using SensePath.Devices.Domain;

namespace SensePath.Devices.Application;

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

/// <summary>Persistence of the devices service. Changes are saved together with outgoing events.</summary>
public interface IDevicesStore
{
    Task<ConfigVersion?> LatestConfigAsync(Guid ownerId, CancellationToken cancellationToken);

    Task<IReadOnlyList<ConfigVersion>> ConfigHistoryAsync(Guid ownerId, CancellationToken cancellationToken);

    void Add(ConfigVersion config);

    Task<PairingCode?> FindCodeAsync(string code, CancellationToken cancellationToken);

    /// <summary>Codes that are not used and not expired; used to avoid handing out the same code twice.</summary>
    Task<bool> CodeInUseAsync(string code, DateTimeOffset now, CancellationToken cancellationToken);

    void Add(PairingCode code);

    Task<IReadOnlyList<Device>> DevicesAsync(Guid ownerId, CancellationToken cancellationToken);

    Task<Device?> FindDeviceAsync(Guid id, CancellationToken cancellationToken);

    Task<Device?> FindDeviceByTokenAsync(string tokenHash, CancellationToken cancellationToken);

    void Add(Device device);

    /// <summary>The user's own published models and those their owners share with everyone.</summary>
    Task<IReadOnlyList<PublishedModel>> PublishedModelsAsync(Guid userId, CancellationToken cancellationToken);

    Task<PublishedModel?> FindModelAsync(Guid modelId, CancellationToken cancellationToken);

    void Upsert(PublishedModel model);

    void Remove(PublishedModel model);

    /// <summary>The owner's active personal items.</summary>
    Task<IReadOnlyList<PersonalItem>> PersonalItemsAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>An item including a removed one (its tombstone).</summary>
    Task<PersonalItem?> FindPersonalItemAsync(Guid itemId, CancellationToken cancellationToken);

    void Add(PersonalItem item);

    Task<IReadOnlyList<DevicePackage>> PackagesAsync(Guid ownerId, CancellationToken cancellationToken);

    Task<DevicePackage?> FindPackageAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Packages of every owner requested before <paramref name="before"/> without a result.</summary>
    Task<IReadOnlyList<DevicePackage>> UnansweredPackagesAsync(DateTimeOffset before, CancellationToken cancellationToken);

    Task<DevicePackage?> LatestReadyPackageAsync(Guid ownerId, CancellationToken cancellationToken);

    void Add(DevicePackage package);

    Task<IReadOnlyList<Delivery>> DeliveriesAsync(Guid ownerId, CancellationToken cancellationToken);

    void Add(Delivery delivery);

    Task SaveAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}

/// <summary>Asks the packager to build a package (an event written through the outbox).</summary>
public interface IDeviceEvents
{
    /// <param name="items">Personal items to compare against on the device (only classes the model knows).</param>
    void PackageRequested(DevicePackage package, PublishedModel model, ConfigVersion config, IReadOnlyList<PersonalItem> items);
}

/// <summary>
/// Asks billing whether the user's trial or subscription is running. Without it new settings and new
/// packages are refused; the device keeps working with what it has (decisions-log 11.8).
/// </summary>
public interface IEntitlements
{
    Task<bool> IsActiveAsync(Guid userId, CancellationToken cancellationToken);
}

/// <summary>A public key the packager signs packages with (devices trust packages signed by any listed key).</summary>
public sealed record SigningKey(string KeyId, string Pem);

/// <summary>Where the packager publishes its public keys.</summary>
public interface ISigningKeys
{
    Task<IReadOnlyList<SigningKey>> ListAsync(CancellationToken cancellationToken);
}

/// <summary>Reads built package files from storage.</summary>
public interface IPackageFiles
{
    Task<Stream> OpenAsync(string bucket, string key, CancellationToken cancellationToken);
}
