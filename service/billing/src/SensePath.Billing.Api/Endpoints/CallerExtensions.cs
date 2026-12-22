using System.Security.Claims;
using SensePath.Billing.Application;
using SensePath.ServiceDefaults;

namespace SensePath.Billing.Api.Endpoints;

internal static class CallerExtensions
{
    public static Caller ToCaller(this ClaimsPrincipal user) => new(user.UserId(), user.IsInRole("admin"));
}
