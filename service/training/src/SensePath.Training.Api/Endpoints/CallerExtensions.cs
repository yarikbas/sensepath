using System.Security.Claims;
using SensePath.ServiceDefaults;
using SensePath.Training.Application;

namespace SensePath.Training.Api.Endpoints;

internal static class CallerExtensions
{
    public static Caller ToCaller(this ClaimsPrincipal user) => new(user.UserId(), user.IsInRole("admin"));
}
