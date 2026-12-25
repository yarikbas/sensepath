using System.Security.Claims;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;
using SensePath.ServiceDefaults;

namespace SensePath.Devices.Api.Endpoints;

public sealed record ConfigResponse(int Version, DeviceSettings Settings, DateTimeOffset CreatedAt);

public sealed record PairingCodeResponse(string Code, DateTimeOffset ExpiresAt);

public sealed record DeviceResponse(Guid Id, string Name, DateTimeOffset PairedAt, DateTimeOffset? LastSeenAt, bool Revoked, Guid? InstalledPackageId);

/// <param name="Name">With the version, as packages call the model.</param>
/// <param name="Title">What the owner calls the model; empty when it was published before models had names.</param>
/// <param name="Author">The name its owner signed the model with; <c>null</c> while the model is only theirs.</param>
public sealed record ModelResponse(
    Guid Id,
    string Name,
    string Title,
    int Version,
    string Purpose,
    string? Author,
    bool Mine,
    IReadOnlyList<string> Labels,
    IReadOnlyDictionary<string, string> ClassNames,
    double Map50,
    ModelQuality? Quality,
    bool HasBlob,
    DateTimeOffset PublishedAt,
    bool Starter)
{
    public static ModelResponse Of(NamedModel named, Guid userId)
    {
        var m = named.Model;
        return new(m.ModelId, m.DisplayName, m.Name, m.Version, m.Purpose, m.Author, m.OwnerId == userId, m.Labels, named.ClassNames, m.Map50, m.Quality, m.BlobKey is not null, m.PublishedAt, m.Starter);
    }
}

/// <summary>What goes into the package: a configuration, or a whole model with every own thing.</summary>
public sealed record RequestPackage(Guid? ModelId = null, Guid? ConfigurationId = null);

public sealed record PersonalItemResponse(Guid Id, string Name, string ClassKey, int Photos, DateTimeOffset ReadyAt);

/// <summary>A personal item in a package and the <see cref="PersonalItemResponse.ReadyAt"/> it had then.</summary>
public sealed record PackedItemResponse(Guid Id, DateTimeOffset ReadyAt);

public sealed record PackageResponse(
    Guid Id,
    Guid ModelId,
    string ModelName,
    int ModelVersion,
    int ConfigVersion,
    Guid? ConfigurationId,
    string? ConfigurationName,
    int? ConfigurationRevision,
    IReadOnlyList<PackedItemResponse> PersonalItems,
    string Status,
    long? SizeBytes,
    string? Sha256,
    string? Error,
    DateTimeOffset RequestedAt,
    DateTimeOffset? ReadyAt);

public sealed record DeliveryResponse(Guid DeviceId, Guid PackageId, string Kind, string? Detail, DateTimeOffset At);

public sealed record PairRequest(string Code, string Name);

public sealed record PairResponse(Guid DeviceId, Guid OwnerId, string Token);

public sealed record DevicePackageResponse(PackageResponse Package, bool AlreadyInstalled);

public sealed record SigningKeyResponse(string KeyId, string Pem);

public sealed record ReportRequest(DeliveryKind Kind, string? Detail = null);

/// <summary>What support has to know to help. No items, no photos, no settings: those are the person's own matter.</summary>
/// <param name="Configuration">The newest package, by the name of its model; <c>null</c> when none was ever built.</param>
public sealed record PersonForSupportResponse(IReadOnlyList<DeviceForSupport> Devices, ConfigurationForSupport? Configuration);

/// <param name="Newest">It works with the newest package that is ready.</param>
public sealed record DeviceForSupport(string Name, DateTimeOffset PairedAt, DateTimeOffset? LastSeenAt, bool Newest);

public sealed record ConfigurationForSupport(string Name, string Status, DateTimeOffset RequestedAt);

internal static class DevicesEndpoints
{
    public const string PairingRateLimit = "pairing";

    public static void MapDevicesEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/").RequireAnyRole(SiteRoles.User).WithTags("Devices");

        api.MapGet("/config", async (ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
            ToResponse(await devices.ConfigAsync(user.ToCaller(), ct)));

        api.MapPut("/config", async (DeviceSettings settings, ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
            ToResponse(await devices.SaveConfigAsync(user.ToCaller(), settings, ct)));

        api.MapGet("/config/history", async (ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
            (await devices.ConfigHistoryAsync(user.ToCaller(), ct)).Select(ToResponse).ToList());

        api.MapPost("/pairing-codes", async (ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
        {
            var code = await devices.CreatePairingCodeAsync(user.ToCaller(), ct);
            return Results.Created((string?)null, new PairingCodeResponse(code.Code, code.ExpiresAt));
        });

        api.MapGet("/devices", async (ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
            (await devices.DevicesAsync(user.ToCaller(), ct)).Select(ToResponse).ToList());

        api.MapDelete("/devices/{id:guid}", async (Guid id, ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
        {
            await devices.RevokeAsync(user.ToCaller(), id, ct);
            return Results.NoContent();
        });

        api.MapGet("/models", async (ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
            (await devices.ModelsAsync(user.ToCaller(), ct)).Select(m => ModelResponse.Of(m, user.ToCaller().UserId)).ToList());

        api.MapGet("/personal-items", async (ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
            (await devices.PersonalItemsAsync(user.ToCaller(), ct))
                .Select(i => new PersonalItemResponse(i.ItemId, i.Name, i.ClassKey, i.PhotoKeys.Count, i.ChangedAt)).ToList());

        api.MapPost("/packages", async (RequestPackage request, ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
        {
            var package = request switch
            {
                { ConfigurationId: { } id } => await devices.LoadConfigurationAsync(user.ToCaller(), id, ct),
                { ModelId: { } id } => await devices.RequestPackageAsync(user.ToCaller(), id, ct),
                _ => throw new DomainException("InvalidRequest", "Name a configuration or a model."),
            };
            return Results.Accepted($"/packages/{package.Id}", ToResponse(package, user.IsInRole("admin")));
        });

        api.MapGet("/packages", async (ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
            (await devices.PackagesAsync(user.ToCaller(), ct)).Select(p => ToResponse(p, user.IsInRole("admin"))).ToList());

        api.MapGet("/packages/{id:guid}/file", async (Guid id, ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
        {
            var (package, file) = await devices.DownloadAsync(user.ToCaller(), id, ct);
            return Results.File(file, "application/zip", FileName(package));
        });

        api.MapGet("/deliveries", async (ClaimsPrincipal user, DevicesService devices, CancellationToken ct) =>
            (await devices.DeliveriesAsync(user.ToCaller(), ct))
                .Select(d => new DeliveryResponse(d.DeviceId, d.PackageId, d.Kind.ToString(), d.Detail, d.At)).ToList());

        api.MapConfigurations();
        api.MapVisibleDevices();

        app.MapGet("/support/people/{id:guid}", async (Guid id, IDevicesStore store, CancellationToken ct) =>
        {
            var packages = (await store.PackagesAsync(id, ct)).OrderByDescending(p => p.RequestedAt).ToList();
            var ready = packages.FirstOrDefault(p => p.Status == PackageStatus.Ready);
            var devices = await store.DevicesAsync(id, ct);
            return new PersonForSupportResponse(
                [.. devices.Where(d => d.IsActive).Select(d => new DeviceForSupport(d.Name, d.PairedAt, d.LastSeenAt, ready is not null && d.InstalledPackageId == ready.Id))],
                packages is [var newest, ..] ? new ConfigurationForSupport(newest.ModelName, newest.Status.ToString(), newest.RequestedAt) : null);
        }).RequireAnyRole(SiteRoles.Support, SiteRoles.Admin).WithTags("Support");

        // ---- Called by the wearable ----
        app.MapShowing();

        app.MapPost("/device/pair", async (PairRequest request, DevicesService devices, CancellationToken ct) =>
            {
                var pairing = await devices.PairAsync(request.Code, request.Name, ct);
                return new PairResponse(pairing.Device.Id, pairing.Device.OwnerId, pairing.Token);
            })
            .AllowAnonymous()
            .RequireRateLimiting(PairingRateLimit)
            .WithTags("Device");

        var device = app.MapGroup("/device").AllowAnonymous().AddEndpointFilter<DeviceAuthFilter>().WithTags("Device");

        device.MapGet("/package", async (HttpContext http, DevicesService devices, CancellationToken ct) =>
        {
            var latest = await devices.LatestForDeviceAsync(http.Device(), ct);
            return latest is null ? Results.NoContent() : Results.Ok(new DevicePackageResponse(ToResponse(latest.Package, isAdmin: false), latest.AlreadyInstalled));
        });

        device.MapGet("/packages/{id:guid}/file", async (Guid id, HttpContext http, DevicesService devices, CancellationToken ct) =>
        {
            var (package, file) = await devices.DownloadForDeviceAsync(http.Device(), id, ct);
            return Results.File(file, "application/zip", FileName(package));
        });

        // Keys the device trusts for package signatures. It asks once, when it is paired.
        device.MapGet("/signing-keys", async (ISigningKeys keys, CancellationToken ct) =>
            (await keys.ListAsync(ct)).Select(k => new SigningKeyResponse(k.KeyId, k.Pem)).ToList());

        device.MapPost("/packages/{id:guid}/report", async (Guid id, ReportRequest report, HttpContext http, DevicesService devices, CancellationToken ct) =>
        {
            await devices.ReportAsync(http.Device(), id, report.Kind, report.Detail, ct);
            return Results.NoContent();
        });
    }

    private static string FileName(DevicePackage package) => $"sensepath-package-{package.Id:N}.zip";

    internal static DeviceResponse ToResponse(Device d) => new(d.Id, d.Name, d.PairedAt, d.LastSeenAt, !d.IsActive, d.InstalledPackageId);

    private static ConfigResponse ToResponse(ConfigVersion c) => new(c.Version, c.Settings, c.CreatedAt);

    /// <summary>The packager's own error text is for admins; everyone else sees only that the package failed.</summary>
    private static PackageResponse ToResponse(DevicePackage p, bool isAdmin) => new(
        p.Id, p.ModelId, p.ModelName, p.ModelVersion, p.ConfigVersion, p.ConfigurationId, p.ConfigurationName, p.ConfigurationRevision, [.. p.PersonalItemIds.Zip(p.PersonalItemTimes, (id, at) => new PackedItemResponse(id, at))], p.Status.ToString(), p.SizeBytes, p.Sha256, isAdmin ? p.Error : null, p.RequestedAt, p.ReadyAt);
}
