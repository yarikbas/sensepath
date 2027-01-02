using SensePath.Devices.Application;

namespace SensePath.Devices.Api.Endpoints;

/// <summary>
/// Wearables authenticate with <c>Authorization: Device &lt;token&gt;</c> (the token they got when pairing).
/// They have no user account and no JWT; a revoked device is refused at once.
/// </summary>
internal sealed class DeviceAuthFilter(DevicesService devices) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var device = await devices.AuthenticateAsync(context.HttpContext.DeviceToken(), context.HttpContext.RequestAborted);
        if (device is null)
        {
            return Results.Unauthorized();
        }

        context.HttpContext.Items[typeof(DeviceCaller)] = device;
        return await next(context);
    }
}

internal static class DeviceCallerExtensions
{
    private const string Scheme = "Device ";

    /// <summary>Empty when the request brings none.</summary>
    public static string DeviceToken(this HttpContext context)
    {
        var header = context.Request.Headers.Authorization.ToString();
        return header.StartsWith(Scheme, StringComparison.Ordinal) ? header[Scheme.Length..].Trim() : string.Empty;
    }

    public static DeviceCaller Device(this HttpContext context) => (DeviceCaller)context.Items[typeof(DeviceCaller)]!;
}
