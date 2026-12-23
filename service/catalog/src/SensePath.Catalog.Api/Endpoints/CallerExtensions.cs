using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

internal static class CallerExtensions
{
    public static Caller ToCaller(this ClaimsPrincipal user) => new(
        user.UserId(),
        IsAdmin: user.IsInRole(SiteRoles.Admin),
        IsUser: user.IsInRole(SiteRoles.User),
        IsHelper: user.IsInRole(SiteRoles.Helper),
        IsAnnotator: user.IsInRole(SiteRoles.Annotator));
}
