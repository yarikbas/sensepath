using System.Security.Claims;
using Microsoft.IdentityModel.JsonWebTokens;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Api.Endpoints;

public sealed record UserResponse(Guid Id, string Email, string DisplayName, string PreferredLanguage, IReadOnlyList<string> Roles, bool Blocked = false);

public sealed record DeleteAccountRequest(string? Password = null);

public sealed record SetRolesRequest(IReadOnlyCollection<string> Roles);

internal static class UserEndpoints
{
    public static void MapUserEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/users/me", async (ClaimsPrincipal principal, IUserAccounts users, CancellationToken ct) =>
            {
                if (!Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id))
                {
                    return Results.Unauthorized();
                }

                var account = await users.FindByIdAsync(id, ct);
                return account is null ? Results.NotFound() : Results.Ok(ToResponse(account));
            })
            .RequireAuthorization()
            .WithTags("Users");

        // The new roles are in the next access token, so the web app refreshes its tokens right after.
        app.MapPut("/users/me/roles", async (SetRolesRequest request, ClaimsPrincipal principal, IUserDirectory directory, CancellationToken ct) =>
            {
                if (!Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id))
                {
                    return Results.Unauthorized();
                }

                return ToResult(await directory.ChooseRolesAsync(id, request.Roles, ct));
            })
            .RequireAuthorization()
            .WithTags("Users");

        // POST, because the password travels in the body.
        app.MapPost("/users/me/delete", async (DeleteAccountRequest request, ClaimsPrincipal principal, AuthService auth, CancellationToken ct) =>
            {
                if (!Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id))
                {
                    return Results.Unauthorized();
                }

                return await auth.DeleteAccountAsync(id, request.Password ?? string.Empty, ct) switch
                {
                    AuthError.None => Results.NoContent(),
                    AuthError.AccountNotFound => Results.NotFound(),
                    AuthError.OwnAdminRole => Results.ValidationProblem(new Dictionary<string, string[]> { ["roles"] = [nameof(AuthError.OwnAdminRole)] }),
                    _ => Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = ["WrongPassword"] }),
                };
            })
            .RequireAuthorization()
            .WithTags("Users");

        var admin = app.MapGroup("/admin/users").WithTags("Admin");

        admin.MapGet("/", async (string? search, int? page, int? pageSize, IUserDirectory directory, CancellationToken ct) =>
            {
                var result = await directory.ListAsync(search, page ?? 1, pageSize ?? 20, ct);
                return Results.Ok(new
                {
                    items = result.Items.Select(ToResponse),
                    result.Total,
                    result.Page,
                    result.PageSize,
                });
            })
            .RequireAuthorization(Policies.AdminOrSupport);

        admin.MapPut("/{id:guid}/roles", async (Guid id, SetRolesRequest request, ClaimsPrincipal caller, IUserDirectory directory, CancellationToken ct) =>
            {
                // Only another admin can take the role away, so the site is never left without an admin.
                if (caller.FindFirstValue(JwtRegisteredClaimNames.Sub) == id.ToString() && !request.Roles.Contains(Roles.Admin))
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]> { ["roles"] = ["OwnAdminRole"] });
                }

                return ToResult(await directory.SetRolesAsync(id, request.Roles, ct));
            })
            .RequireAuthorization(Policies.Admin);

        admin.MapPut("/{id:guid}/block", async (Guid id, ClaimsPrincipal caller, AuthService auth, CancellationToken ct) =>
                Guid.TryParse(caller.FindFirstValue(JwtRegisteredClaimNames.Sub), out var me)
                    ? ToResult(await auth.BlockAsync(me, id, ct))
                    : Results.Unauthorized())
            .RequireAuthorization(Policies.Admin);

        admin.MapDelete("/{id:guid}/block", async (Guid id, AuthService auth, CancellationToken ct) =>
                ToResult(await auth.UnblockAsync(id, ct)))
            .RequireAuthorization(Policies.Admin);

        app.MapGet("/admin/stats", async (IUserDirectory directory, TimeProvider clock, CancellationToken ct) =>
            {
                var now = clock.GetUtcNow();
                var stats = await directory.StatsAsync(now.AddDays(-StatsResponse.Days), ct);
                var counters = new Dictionary<string, long>(StringComparer.Ordinal)
                {
                    ["users"] = stats.Users,
                    ["confirmed"] = stats.Confirmed,
                    ["admins"] = stats.ByRole.GetValueOrDefault(Roles.Admin),
                    ["support"] = stats.ByRole.GetValueOrDefault(Roles.Support),
                };
                return new StatsResponse(counters, new Dictionary<string, IReadOnlyList<DayValue>>
                {
                    ["registrations"] = StatsResponse.PerDay(stats.RegisteredSince, now),
                });
            })
            .RequireAuthorization(Policies.Admin)
            .WithTags("Admin");
    }

    private static IResult ToResult(AuthError error) => error switch
    {
        AuthError.None => Results.NoContent(),
        AuthError.OwnAccount => Results.ValidationProblem(new Dictionary<string, string[]> { ["user"] = [nameof(AuthError.OwnAccount)] }),
        _ => Results.NotFound(),
    };

    private static IResult ToResult(SetRolesOutcome outcome) => outcome switch
    {
        SetRolesOutcome.Updated => Results.NoContent(),
        SetRolesOutcome.UserNotFound => Results.NotFound(),
        SetRolesOutcome.Conflict => Results.Conflict(),
        _ => Results.ValidationProblem(new Dictionary<string, string[]> { ["roles"] = [outcome.ToString()] }),
    };

    private static UserResponse ToResponse(UserAccount a) => new(a.Id, a.Email, a.DisplayName, a.PreferredLanguage, a.Roles, a.Blocked);
}

internal static class Policies
{
    public const string Admin = "admin";
    public const string AdminOrSupport = "admin-or-support";

    public static void Configure(Microsoft.AspNetCore.Authorization.AuthorizationOptions options)
    {
        options.AddPolicy(Admin, p => p.RequireRole(Roles.Admin));
        options.AddPolicy(AdminOrSupport, p => p.RequireRole(Roles.Admin, Roles.Support));
    }
}
