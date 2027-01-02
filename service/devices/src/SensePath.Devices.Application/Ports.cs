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

    /// <summary>The configurations of the owner, the oldest first.</summary>
    Task<IReadOnlyList<Configuration>> ConfigurationsAsync(Guid ownerId, CancellationToken cancellationToken);

    Task<Configuration?> FindConfigurationAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Configurations of all people whose model should have learned everything by <paramref name="now"/>.</summary>
    Task<IReadOnlyList<Configuration>> TrainedByAsync(DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>
    /// Runs <paramref name="change"/> of the owner's configurations when nothing else changes them, and commits what it has
    /// saved. It runs again if something else (a training that has finished) was faster.
    /// </summary>
    Task<T> InTurnAsync<T>(Guid ownerId, Func<Task<T>> change, CancellationToken cancellationToken);

    void Add(Configuration configuration);

    void Remove(Configuration configuration);

    /// <summary>Devices in the network that wait to be paired, in the order they appeared.</summary>
    Task<IReadOnlyList<VisibleDevice>> VisibleDevicesAsync(string network, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>Also one that is taken or no longer visible.</summary>
    Task<VisibleDevice?> FindVisibleDeviceAsync(Guid id, CancellationToken cancellationToken);

    Task<VisibleDevice?> FindVisibleDeviceByTokenAsync(string tokenHash, CancellationToken cancellationToken);

    void Add(VisibleDevice device);

    void Remove(VisibleDevice device);

    /// <summary>Deletes those that stopped being visible before the moment, with the addresses of their networks.</summary>
    Task DeleteVisibleDevicesAsync(DateTimeOffset before, CancellationToken cancellationToken);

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

    /// <summary>Is one of these things somebody else's?</summary>
    Task<bool> AnyOfOthersAsync(IReadOnlyCollection<Guid> itemIds, Guid ownerId, CancellationToken cancellationToken);

    void Add(PersonalItem item);

    Task<DatasetClassNames?> FindClassNamesAsync(Guid datasetId, CancellationToken cancellationToken);

    Task<IReadOnlyList<DatasetClassNames>> ClassNamesAsync(IReadOnlyCollection<Guid> datasetIds, CancellationToken cancellationToken);

    void Add(DatasetClassNames names);

    void Remove(DatasetClassNames names);

    void Remove(PersonalItem item);

    Task<IReadOnlyList<DevicePackage>> PackagesAsync(Guid ownerId, CancellationToken cancellationToken);

    Task<DevicePackage?> FindPackageAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Packages of every owner requested before <paramref name="before"/> without a result.</summary>
    Task<IReadOnlyList<DevicePackage>> UnansweredPackagesAsync(DateTimeOffset before, CancellationToken cancellationToken);

    /// <summary>Of the owner's ready and removed packages the one requested last.</summary>
    Task<DevicePackage?> LatestFinishedPackageAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>Packages with photos of the personal item inside.</summary>
    Task<IReadOnlyList<DevicePackage>> PackagesWithAsync(Guid itemId, CancellationToken cancellationToken);

    /// <summary>Every package of the owner that has a file in storage.</summary>
    Task<IReadOnlyList<DevicePackage>> PackagesWithFileAsync(Guid ownerId, CancellationToken cancellationToken);

    void Add(DevicePackage package);

    Task<IReadOnlyList<Delivery>> DeliveriesAsync(Guid ownerId, CancellationToken cancellationToken);

    void Add(Delivery delivery);

    /// <summary>Deletes every row that belongs to the user, and remembers that the account is gone.</summary>
    Task DeleteUserAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>An event about a person may come after they have deleted the account; it must not bring anything back.</summary>
    Task<bool> IsDeletedAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Whether an admin has blocked the owner; then their devices are refused.</summary>
    Task<bool> IsOwnerBlockedAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>
    /// Records the block as of <paramref name="at"/>, so the owner's devices are refused until unblocked.
    /// Idempotent, and safe against out-of-order delivery: an event older than the last transition is ignored.
    /// </summary>
    Task ApplyBlockAsync(Guid ownerId, DateTimeOffset at, CancellationToken cancellationToken);

    /// <summary>
    /// Records the unblock as of <paramref name="at"/>, so the owner's devices work again. Idempotent, and
    /// safe against out-of-order delivery: an event older than the last transition is ignored.
    /// </summary>
    Task ApplyUnblockAsync(Guid ownerId, DateTimeOffset at, CancellationToken cancellationToken);

    /// <summary>
    /// Drops the owner's block row on account deletion so nothing of them is left behind.
    /// </summary>
    Task MarkOwnerDeletedAsync(Guid ownerId, CancellationToken cancellationToken);

    Task SaveAsync(CancellationToken cancellationToken);

    /// <summary>False, and nothing is saved, when somebody else has changed the same rows since they were read.</summary>
    Task<bool> TrySaveAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}

/// <summary>What this service announces (events written through the outbox).</summary>
public interface IDeviceEvents
{
    /// <summary>Asks the packager to build a package.</summary>
    /// <param name="classNames">Class key → name the device speaks; keys without a known name are missing.</param>
    /// <param name="items">Personal items to compare against on the device (only classes the model knows).</param>
    void PackageRequested(DevicePackage package, PublishedModel model, DeviceSettings settings, IReadOnlyDictionary<string, string> classNames, IReadOnlyList<PersonalItem> items);

    /// <summary>The model of the configuration knows everything in it.</summary>
    /// <param name="demo">Nothing was taught, see <see cref="IModelTrainer.IsDemo"/>.</param>
    void ConfigurationTrained(Configuration configuration, DateTimeOffset at, bool demo);
}

/// <summary>Teaches a model things it does not know, in the cloud.</summary>
public interface IModelTrainer
{
    /// <summary>It only pretends: the model stays as it was.</summary>
    bool IsDemo { get; }

    /// <returns>When the model should be ready.</returns>
    Task<DateTimeOffset> StartAsync(Configuration configuration, IReadOnlyList<string> things, CancellationToken cancellationToken);
}

/// <summary>
/// Asks billing whether the user's trial or subscription is running. Without it new settings, new packages and
/// downloads are refused; the device keeps working with what it has (decisions-log 11.8).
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

/// <summary>Built package files in storage.</summary>
public interface IPackageFiles
{
    /// <summary><c>null</c> when there is no such file.</summary>
    Task<Stream?> OpenAsync(string bucket, string key, CancellationToken cancellationToken);

    /// <summary>Deletes the file; one that is already gone is fine too.</summary>
    /// <exception cref="HttpRequestException">Storage does not answer; try again later.</exception>
    Task DeleteAsync(string bucket, string key, CancellationToken cancellationToken);
}
