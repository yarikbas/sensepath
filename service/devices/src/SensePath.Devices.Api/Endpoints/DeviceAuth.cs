using SensePath.Devices.Application;

namespace SensePath.Devices.Api.Endpoints;

/// <summary>
/// Wearables authenticate with <c>Authorization: Device &lt;token&gt;</c> (the token they got when pairing).
/// They have no user account and no JWT; a revoked device is refused at once.
/// </summary>
internal sealed class DeviceAuthFilter(DevicesService devices) : IEndpointFilter
{
    private const string Scheme = "Device ";

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var header = context.HttpContext.Request.Headers.Authorization.ToString();
        var token = header.StartsWith(Scheme, StringComparison.Ordinal) ? header[Scheme.Length..].Trim() : string.Empty;
        var device = await devices.AuthenticateAsync(token, context.HttpContext.RequestAborted);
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
    public static DeviceCaller Device(this HttpContext context) => (DeviceCaller)context.Items[typeof(DeviceCaller)]!;
}
