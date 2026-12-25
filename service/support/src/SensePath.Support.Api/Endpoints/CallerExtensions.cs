using System.Security.Claims;
using SensePath.ServiceDefaults;
using SensePath.Support.Application;

namespace SensePath.Support.Api.Endpoints;

internal static class CallerExtensions
{
    public static Caller ToCaller(this ClaimsPrincipal user) =>
        new(user.UserId(), user.FindFirst("name")?.Value ?? string.Empty, user.IsInRole(SiteRoles.Support), user.IsInRole(SiteRoles.Admin));
}
