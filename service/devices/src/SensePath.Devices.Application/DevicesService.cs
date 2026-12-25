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

/// <summary>A device that has just become visible, and the secret only it knows.</summary>
public sealed record Showing(VisibleDevice Device, string Token);

/// <summary>Device settings, pairing, packages and the delivery log.</summary>
public sealed class DevicesService(IDevicesStore store, IDeviceEvents events, IPackageFiles files, IEntitlements entitlements, TimeProvider clock)
{
    private const int MaxCodeAttempts = 20;

    private static readonly TimeSpan ForgetVisibleAfter = TimeSpan.FromHours(1);

    // ---- Settings ----

    public async Task<ConfigVersion> ConfigAsync(Caller caller, CancellationToken ct) =>
        await store.LatestConfigAsync(caller.UserId, ct) ?? ConfigVersion.Create(caller.UserId, null, DeviceSettings.Default, clock.GetUtcNow());

    public Task<IReadOnlyList<ConfigVersion>> ConfigHistoryAsync(Caller caller, CancellationToken ct) =>
        store.ConfigHistoryAsync(caller.UserId, ct);

    public async Task<ConfigVersion> SaveConfigAsync(Caller caller, DeviceSettings settings, CancellationToken ct)
    {
        await entitlements.RequireAsync(caller.UserId, ct);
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
        var token = NewToken();
        var device = Device.Pair(pairing.OwnerId, deviceName, Hash(token), now);
        store.Add(device);
        await store.SaveAsync(ct);
        return new Pairing(device, token);
    }

    /// <summary>The person has pressed "connect" on the device: people in the same network see it on the website for a while.</summary>
    /// <param name="currentToken">The token of a device that is paired already; its old record goes when somebody takes it.</param>
    public async Task<Showing> ShowAsync(string name, string network, string? currentToken, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var around = await store.VisibleDevicesAsync(network, now, ct);
        var previous = string.IsNullOrWhiteSpace(currentToken) ? null : await store.FindDeviceByTokenAsync(Hash(currentToken), ct);
        var token = NewToken();
        var visible = VisibleDevice.Show(name, [.. around.Select(d => d.Name)], network, Hash(token), previous?.Id, now);
        store.Add(visible);
        await store.SaveAsync(ct);
        return new Showing(visible, token);
    }

    /// <summary>The device asks whether somebody has taken it. Null: the secret is unknown.</summary>
    public Task<VisibleDevice?> ShownAsync(string token, CancellationToken ct) => store.FindVisibleDeviceByTokenAsync(Hash(token), ct);

    /// <summary>The device does not want to be seen any more. One that somebody has taken in the meantime stays taken.</summary>
    public async Task<VisibleDevice?> HideAsync(string token, CancellationToken ct)
    {
        var visible = await store.FindVisibleDeviceByTokenAsync(Hash(token), ct);
        if (visible is not { DeviceId: null })
        {
            return visible;
        }

        store.Remove(visible);
        return await store.TrySaveAsync(ct) ? null : await store.FindVisibleDeviceByTokenAsync(Hash(token), ct);
    }

    public Task<IReadOnlyList<VisibleDevice>> VisibleDevicesAsync(string network, CancellationToken ct) =>
        store.VisibleDevicesAsync(network, clock.GetUtcNow(), ct);

    /// <summary>Pairs a visible device with the caller. Whoever comes second, or calls from another network, finds nothing.</summary>
    public async Task<Device> TakeAsync(Caller caller, Guid visibleDeviceId, string network, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var visible = await store.FindVisibleDeviceAsync(visibleDeviceId, ct);
        if (visible is null || visible.Network != network || !visible.IsVisible(now))
        {
            throw new NotFoundException("The device is no longer visible.");
        }

        var device = visible.Take(caller.UserId, now);
        store.Add(device);
        if (visible.PreviousDeviceId is { } previousId)
        {
            (await store.FindDeviceAsync(previousId, ct))?.Revoke(now);
        }

        return await store.TrySaveAsync(ct) ? device : throw new NotFoundException("The device is no longer visible.");
    }

    /// <summary>A device that was cut off has some time to learn that it was taken; then its row is of no use.</summary>
    public Task ForgetVisibleAsync(CancellationToken ct) => store.DeleteVisibleDevicesAsync(clock.GetUtcNow() - ForgetVisibleAfter, ct);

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

    /// <summary>A package with a model, everything it knows and every own thing of the person.</summary>
    public async Task<DevicePackage> RequestPackageAsync(Caller caller, Guid modelId, CancellationToken ct)
    {
        await entitlements.RequireAsync(caller.UserId, ct);
        var model = await store.VisibleModelAsync(modelId, caller.UserId, ct);
        return await PackAsync(caller, model, null, ct);
    }

    /// <summary>A package with a configuration: only its things and its own things.</summary>
    public async Task<DevicePackage> LoadConfigurationAsync(Caller caller, Guid configurationId, CancellationToken ct)
    {
        await entitlements.RequireAsync(caller.UserId, ct);
        var configuration = await store.OwnConfigurationAsync(configurationId, caller.UserId, ct);
        var model = await store.VisibleModelAsync(configuration.ModelId, caller.UserId, ct);
        return await PackAsync(caller, model, configuration, ct);
    }

    private async Task<DevicePackage> PackAsync(Caller caller, PublishedModel model, Configuration? configuration, CancellationToken ct)
    {
        var config = await store.LatestConfigAsync(caller.UserId, ct);
        if (config is null)
        {
            // The defaults become version 1, so the package says exactly which settings it carries.
            config = ConfigVersion.Create(caller.UserId, null, DeviceSettings.Default, clock.GetUtcNow());
            store.Add(config);
        }

        var labels = model.Labels.ToHashSet(StringComparer.Ordinal);
        var chosen = configuration?.Items.Select(i => i.ItemId).ToHashSet();
        var items = (await store.PersonalItemsAsync(caller.UserId, ct)).Where(i => labels.Contains(i.ClassKey) && chosen?.Contains(i.ItemId) != false).ToList();
        var settings = configuration?.Settings(config.Settings, model, [.. items.Select(i => i.ClassKey)]) ?? config.Settings;
        var package = DevicePackage.Request(caller.UserId, model, config.Version, items, configuration, clock.GetUtcNow());
        store.Add(package);
        var names = await store.FindClassNamesAsync(model.DatasetId, ct);
        events.PackageRequested(package, model, settings, names?.Names ?? new Dictionary<string, string>(), items);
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

        await entitlements.RequireAsync(caller.UserId, ct);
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

        await entitlements.RequireAsync(device.OwnerId, ct);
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

    private static string NewToken() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
