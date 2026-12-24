using System.Security.Cryptography;
using System.Text;
using SensePath.Devices.Domain;

namespace SensePath.Devices.Application;

/// <summary>A paired device's identity after its token was checked.</summary>
public sealed record DeviceCaller(Guid DeviceId, Guid OwnerId);

/// <summary>What a device gets when it asks for its newest package.</summary>
public sealed record PackageForDevice(DevicePackage Package, bool AlreadyInstalled);

/// <summary>Result of pairing: the device keeps the token; the service only keeps its hash.</summary>
public sealed record Pairing(Device Device, string Token);

/// <summary>Device settings, pairing, packages and the delivery log.</summary>
public sealed class DevicesService(IDevicesStore store, IDeviceEvents events, IPackageFiles files, IEntitlements entitlements, TimeProvider clock)
{
    private const int MaxCodeAttempts = 20;

    // ---- Settings ----

    public async Task<ConfigVersion> ConfigAsync(Caller caller, CancellationToken ct) =>
        await store.LatestConfigAsync(caller.UserId, ct) ?? ConfigVersion.Create(caller.UserId, null, DeviceSettings.Default, clock.GetUtcNow());

    public Task<IReadOnlyList<ConfigVersion>> ConfigHistoryAsync(Caller caller, CancellationToken ct) =>
        store.ConfigHistoryAsync(caller.UserId, ct);

    public async Task<ConfigVersion> SaveConfigAsync(Caller caller, DeviceSettings settings, CancellationToken ct)
    {
        await RequireSubscriptionAsync(caller.UserId, ct);
        var previous = await store.LatestConfigAsync(caller.UserId, ct);
        var config = ConfigVersion.Create(caller.UserId, previous, settings, clock.GetUtcNow());
        store.Add(config);
        await store.SaveAsync(ct);
        return config;
    }

    // ---- Pairing ----

    public async Task<PairingCode> CreatePairingCodeAsync(Caller caller, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        for (var attempt = 0; attempt < MaxCodeAttempts; attempt++)
        {
            var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6", System.Globalization.CultureInfo.InvariantCulture);
            if (await store.CodeInUseAsync(code, now, ct))
            {
                continue;
            }

            var pairing = PairingCode.Create(caller.UserId, code, now);
            store.Add(pairing);
            await store.SaveAsync(ct);
            return pairing;
        }

        throw new InvalidOperationException("Could not find a free pairing code.");
    }

    public async Task<Pairing> PairAsync(string code, string deviceName, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var pairing = await store.FindCodeAsync(code?.Trim() ?? string.Empty, ct)
            ?? throw new DomainException("PairingCodeInvalid", "The pairing code is wrong, used or expired.");
        pairing.Use(now);
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var device = Device.Pair(pairing.OwnerId, deviceName, Hash(token), now);
        store.Add(device);
        await store.SaveAsync(ct);
        return new Pairing(device, token);
    }

    /// <summary>Checks a device token. Unknown or revoked devices get null.</summary>
    public async Task<DeviceCaller?> AuthenticateAsync(string token, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return null;
        }

        var device = await store.FindDeviceByTokenAsync(Hash(token), ct);
        if (device is not { IsActive: true })
        {
            return null;
        }

        // A blocked account is kept out everywhere, including on its paired devices.
        if (await store.IsOwnerBlockedAsync(device.OwnerId, ct))
        {
            return null;
        }

        device.Seen(clock.GetUtcNow());
        await store.SaveAsync(ct);
        return new DeviceCaller(device.Id, device.OwnerId);
    }

    public Task<IReadOnlyList<Device>> DevicesAsync(Caller caller, CancellationToken ct) => store.DevicesAsync(caller.UserId, ct);

    public async Task RevokeAsync(Caller caller, Guid deviceId, CancellationToken ct)
    {
        var device = await store.FindDeviceAsync(deviceId, ct);
        if (device is null || device.OwnerId != caller.UserId)
        {
            throw new NotFoundException("Device not found.");
        }

        device.Revoke(clock.GetUtcNow());
        await store.SaveAsync(ct);
    }

    // ---- Models and packages ----

    public async Task<IReadOnlyList<NamedModel>> ModelsAsync(Caller caller, CancellationToken ct)
    {
        var models = await store.PublishedModelsAsync(caller.UserId, ct);
        var names = (await store.ClassNamesAsync([.. models.Select(m => m.DatasetId).Distinct()], ct)).ToDictionary(n => n.DatasetId, n => n.Names);
        return [.. models.Select(m => new NamedModel(m, names.GetValueOrDefault(m.DatasetId) ?? new Dictionary<string, string>()))];
    }

    public async Task<DevicePackage> RequestPackageAsync(Caller caller, Guid modelId, CancellationToken ct)
    {
        await RequireSubscriptionAsync(caller.UserId, ct);
        var model = await store.FindModelAsync(modelId, ct);
        if (model is null || !model.IsVisibleTo(caller.UserId))
        {
            throw new NotFoundException("Model not found or not published.");
        }

        var config = await store.LatestConfigAsync(caller.UserId, ct);
        if (config is null)
        {
            // The defaults become version 1, so the package says exactly which settings it carries.
            config = ConfigVersion.Create(caller.UserId, null, DeviceSettings.Default, clock.GetUtcNow());
            store.Add(config);
        }

        var labels = model.Labels.ToHashSet(StringComparer.Ordinal);
        var items = (await store.PersonalItemsAsync(caller.UserId, ct)).Where(i => labels.Contains(i.ClassKey)).ToList();
        var package = DevicePackage.Request(caller.UserId, model.ModelId, model.Version, model.DisplayName, config.Version, items, clock.GetUtcNow());
        store.Add(package);
        var names = await store.FindClassNamesAsync(model.DatasetId, ct);
        events.PackageRequested(package, model, config, names?.Names ?? new Dictionary<string, string>(), items);
        await store.SaveAsync(ct);
        return package;
    }

    public Task<IReadOnlyList<PersonalItem>> PersonalItemsAsync(Caller caller, CancellationToken ct) => store.PersonalItemsAsync(caller.UserId, ct);

    public Task<IReadOnlyList<DevicePackage>> PackagesAsync(Caller caller, CancellationToken ct) => store.PackagesAsync(caller.UserId, ct);

    public async Task<(DevicePackage Package, Stream File)> DownloadAsync(Caller caller, Guid packageId, CancellationToken ct)
    {
        var package = await store.FindPackageAsync(packageId, ct);
        if (package is null || package.OwnerId != caller.UserId)
        {
            throw new NotFoundException("Package not found.");
        }

        await RequireSubscriptionAsync(caller.UserId, ct);
        return (package, await OpenAsync(package, ct));
    }

    public Task<IReadOnlyList<Delivery>> DeliveriesAsync(Caller caller, CancellationToken ct) => store.DeliveriesAsync(caller.UserId, ct);

    // ---- Device side ----

    public async Task<PackageForDevice?> LatestForDeviceAsync(DeviceCaller device, CancellationToken ct)
    {
        // The newest one was removed: the device keeps what it has rather than going back to an older package.
        var package = await store.LatestFinishedPackageAsync(device.OwnerId, ct);
        if (package is not { Status: PackageStatus.Ready })
        {
            return null;
        }

        var self = await store.FindDeviceAsync(device.DeviceId, ct);
        return new PackageForDevice(package, self?.InstalledPackageId == package.Id);
    }

    public async Task<(DevicePackage Package, Stream File)> DownloadForDeviceAsync(DeviceCaller device, Guid packageId, CancellationToken ct)
    {
        var package = await store.FindPackageAsync(packageId, ct);
        if (package is null || package.OwnerId != device.OwnerId)
        {
            throw new NotFoundException("Package not found.");
        }

        await RequireSubscriptionAsync(device.OwnerId, ct);
        var file = await OpenAsync(package, ct);
        store.Add(Delivery.Record(device.DeviceId, package.Id, DeliveryKind.Downloaded, null, clock.GetUtcNow()));
        await store.SaveAsync(ct);
        return (package, file);
    }

    public async Task ReportAsync(DeviceCaller device, Guid packageId, DeliveryKind kind, string? detail, CancellationToken ct)
    {
        var package = await store.FindPackageAsync(packageId, ct);
        if (package is null || package.OwnerId != device.OwnerId)
        {
            throw new NotFoundException("Package not found.");
        }

        store.Add(Delivery.Record(device.DeviceId, packageId, kind, detail, clock.GetUtcNow()));
        if (kind == DeliveryKind.Installed)
        {
            (await store.FindDeviceAsync(device.DeviceId, ct))?.Installed(packageId);
        }

        await store.SaveAsync(ct);
    }

    private async Task<Stream> OpenAsync(DevicePackage package, CancellationToken ct)
    {
        if (package.Status != PackageStatus.Ready || package.Bucket is null || package.Key is null)
        {
            throw new DomainException("PackageNotReady", "The package is not built yet.");
        }

        return await files.OpenAsync(package.Bucket, package.Key, ct);
    }

    private static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private async Task RequireSubscriptionAsync(Guid userId, CancellationToken ct)
    {
        if (!await entitlements.IsActiveAsync(userId, ct))
        {
            throw new DomainException("SubscriptionRequired", "The trial or subscription has ended. The device keeps its current package.");
        }
    }
}
