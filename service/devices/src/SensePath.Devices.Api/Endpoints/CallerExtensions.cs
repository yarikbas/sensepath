using System.Security.Claims;
using SensePath.Devices.Application;
using SensePath.ServiceDefaults;

namespace SensePath.Devices.Api.Endpoints;

internal static class CallerExtensions
{
    public static Caller ToCaller(this ClaimsPrincipal user) => new(user.UserId(), user.IsInRole("admin"));
}
