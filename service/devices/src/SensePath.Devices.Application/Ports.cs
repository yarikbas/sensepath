using SensePath.Devices.Domain;

namespace SensePath.Devices.Application;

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

    Task<IReadOnlyList<PublishedModel>> PublishedModelsAsync(CancellationToken cancellationToken);

    Task<PublishedModel?> FindModelAsync(Guid modelId, CancellationToken cancellationToken);

    void Upsert(PublishedModel model);

    void Remove(PublishedModel model);

    Task<IReadOnlyList<DevicePackage>> PackagesAsync(Guid ownerId, CancellationToken cancellationToken);

    Task<DevicePackage?> FindPackageAsync(Guid id, CancellationToken cancellationToken);

    Task<DevicePackage?> LatestReadyPackageAsync(Guid ownerId, CancellationToken cancellationToken);

    void Add(DevicePackage package);

    Task<IReadOnlyList<Delivery>> DeliveriesAsync(Guid ownerId, CancellationToken cancellationToken);

    void Add(Delivery delivery);

    Task SaveAsync(CancellationToken cancellationToken);
}

/// <summary>Asks the packager to build a package (an event written through the outbox).</summary>
public interface IDeviceEvents
{
    void PackageRequested(DevicePackage package, PublishedModel model, ConfigVersion config);
}

/// <summary>Reads built package files from storage.</summary>
/// <summary>A public key the packager signs packages with (devices trust packages signed by any listed key).</summary>
public sealed record SigningKey(string KeyId, string Pem);

/// <summary>Where the packager publishes its public keys.</summary>
public interface ISigningKeys
{
    Task<IReadOnlyList<SigningKey>> ListAsync(CancellationToken cancellationToken);
}

public interface IPackageFiles
{
    Task<Stream> OpenAsync(string bucket, string key, CancellationToken cancellationToken);
}
