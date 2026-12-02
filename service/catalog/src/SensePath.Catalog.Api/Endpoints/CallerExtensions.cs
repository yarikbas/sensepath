using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

internal static class CallerExtensions
{
    public static Caller ToCaller(this ClaimsPrincipal user) => new(user.UserId(), user.IsInRole("admin"));
}
