using System.Net;
using System.Security.Claims;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;

namespace SensePath.Devices.Api.Endpoints;

public sealed record VisibleDeviceResponse(Guid Id, string Name, DateTimeOffset VisibleUntil);

public sealed record ShowRequest(string Name);

/// <param name="Name">Under which people see it; the device says it aloud.</param>
/// <param name="Token">The secret of the device. After somebody takes it, this is its device token.</param>
public sealed record ShowResponse(string Name, string Token, DateTimeOffset VisibleUntil);

/// <param name="State"><c>visible</c>, <c>paired</c> (then with the ids) or <c>expired</c>.</param>
public sealed record ShownResponse(string State, Guid? DeviceId = null, Guid? OwnerId = null);

/// <summary>
/// Pairing without a code: the person presses "connect" on the device, and the website shows it to people who call from the
/// same network. The gateway reports the address of the client in X-Forwarded-For (see Program.cs).
/// </summary>
internal static class VisibleDevicesEndpoints
{
    /// <summary>What the website calls.</summary>
    public static void MapVisibleDevices(this RouteGroupBuilder api)
    {
        api.MapGet("/visible-devices", async (HttpContext http, DevicesService devices, CancellationToken ct) =>
            (await devices.VisibleDevicesAsync(NetworkOf(http), ct)).Select(d => new VisibleDeviceResponse(d.Id, d.Name, d.VisibleUntil)).ToList());

        api.MapPost("/visible-devices/{id:guid}/pair", async (Guid id, ClaimsPrincipal user, HttpContext http, DevicesService devices, CancellationToken ct) =>
            Results.Created((string?)null, DevicesEndpoints.ToResponse(await devices.TakeAsync(user.ToCaller(), id, NetworkOf(http), ct))));
    }

    /// <summary>What the wearable calls.</summary>
    public static void MapShowing(this IEndpointRouteBuilder app)
    {
        var showing = app.MapGroup("/device/visible").AllowAnonymous().WithTags("Device");

        showing.MapPost("/", async (ShowRequest request, HttpContext http, DevicesService devices, CancellationToken ct) =>
            {
                var shown = await devices.ShowAsync(request.Name, NetworkOf(http), http.DeviceToken(), ct);
                return Results.Created((string?)null, new ShowResponse(shown.Device.Name, shown.Token, shown.Device.VisibleUntil));
            })
            .RequireRateLimiting(DevicesEndpoints.PairingRateLimit);

        showing.MapGet("/", async (HttpContext http, DevicesService devices, TimeProvider clock, CancellationToken ct) =>
            Results.Ok(ToResponse(await devices.ShownAsync(http.DeviceToken(), ct), clock.GetUtcNow())));

        showing.MapDelete("/", async (HttpContext http, DevicesService devices, TimeProvider clock, CancellationToken ct) =>
            Results.Ok(ToResponse(await devices.HideAsync(http.DeviceToken(), ct), clock.GetUtcNow())));
    }

    private static ShownResponse ToResponse(VisibleDevice? device, DateTimeOffset now) =>
        device is { DeviceId: { } id } ? new ShownResponse("paired", id, device.OwnerId)
        : device?.IsVisible(now) == true ? new ShownResponse("visible")
        : new ShownResponse("expired");

    private static string NetworkOf(HttpContext http) => Network.Of(http.Connection.RemoteIpAddress ?? IPAddress.None);
}
