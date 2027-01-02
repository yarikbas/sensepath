using System.Security.Claims;
using Microsoft.IdentityModel.JsonWebTokens;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;
using SensePath.Identity.Domain;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Messaging;
using SensePath.ServiceDefaults;

namespace SensePath.Identity.Api.Endpoints;

/// <param name="AnnotatorRequest"><c>Waiting</c> or <c>Declined</c> when the person asked to become an annotator.</param>
public sealed record UserResponse(
    Guid Id, string Email, string DisplayName, string PreferredLanguage, IReadOnlyList<string> Roles, bool Blocked, DateTimeOffset RegisteredAt, string? AnnotatorRequest);

public sealed record DeleteAccountRequest(Guid CodeId = default, string? Code = null);

public sealed record SetLanguageRequest(string? Language);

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

        // The site has changed its language, so the letters follow.
        app.MapPut("/users/me/language", async (SetLanguageRequest request, ClaimsPrincipal principal, IUserAccounts users, CancellationToken ct) =>
                !Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id) ? Results.Unauthorized()
                    : !Validation.IsLanguage(request.Language) ? Results.ValidationProblem(new Dictionary<string, string[]> { ["language"] = ["UnsupportedLanguage"] })
                    : await users.SetLanguageAsync(id, request.Language!, ct) ? Results.NoContent() : Results.NotFound())
            .RequireAuthorization()
            .WithTags("Users");

        app.MapPut("/users/me/annotator-request", (ClaimsPrincipal principal, IUserAccounts users, CancellationToken ct) =>
                RequestAnnotatorAsync(principal, users, wanted: true, ct))
            .RequireAuthorization()
            .WithTags("Users");

        app.MapDelete("/users/me/annotator-request", (ClaimsPrincipal principal, IUserAccounts users, CancellationToken ct) =>
                RequestAnnotatorAsync(principal, users, wanted: false, ct))
            .RequireAuthorization()
            .WithTags("Users");

        app.MapPost("/users/me/delete/code", async (ClaimsPrincipal principal, AuthService auth, CancellationToken ct) =>
                Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id)
                    ? AuthEndpoints.LoginResponse(await auth.SendDeletionCodeAsync(id, ct))
                    : Results.Unauthorized())
            .RequireAuthorization()
            .WithTags("Users");

        // POST, because the code travels in the body.
        app.MapPost("/users/me/delete", async (DeleteAccountRequest request, ClaimsPrincipal principal, AuthService auth, CancellationToken ct) =>
            {
                if (!Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id))
                {
                    return Results.Unauthorized();
                }

                return await auth.DeleteAccountAsync(id, request.CodeId, request.Code ?? string.Empty, ct) switch
                {
                    AuthError.None => Results.NoContent(),
                    AuthError.AccountNotFound => Results.NotFound(),
                    AuthError.OwnAdminRole => Results.ValidationProblem(new Dictionary<string, string[]> { ["roles"] = [nameof(AuthError.OwnAdminRole)] }),
                    _ => Results.ValidationProblem(AuthEndpoints.InvalidCode),
                };
            })
            .RequireAuthorization()
            .WithTags("Users");

        var admin = app.MapGroup("/admin/users").WithTags("Admin");

        admin.MapGet("/", async (string? search, string? role, bool? annotatorRequests, int? page, int? pageSize, IUserDirectory directory, CancellationToken ct) =>
            {
                var result = await directory.ListAsync(search, role, annotatorRequests ?? false, page ?? 1, pageSize ?? 20, ct);
                return Results.Ok(new
                {
                    items = result.Items.Select(ToResponse),
                    result.Total,
                    result.Page,
                    result.PageSize,
                });
            })
            .RequireAuthorization(Policies.AdminOrSupport);

        // The journal knows only ids, and its admins may not be admins any more.
        admin.MapGet("/names", async (Guid[] ids, IUserDirectory directory, CancellationToken ct) =>
                ids.Length > 1000 ? Results.BadRequest() : Results.Ok(await directory.NamesAsync(ids, ct)))
            .RequireAuthorization(Policies.Admin);

        admin.MapPut("/{id:guid}/roles", async (Guid id, SetRolesRequest request, ClaimsPrincipal caller, IUserDirectory directory, CancellationToken ct) =>
            {
                if (!Guid.TryParse(caller.FindFirstValue(JwtRegisteredClaimNames.Sub), out var me))
                {
                    return Results.Unauthorized();
                }

                // Only another admin can take the role away, so the site is never left without an admin.
                if (me == id && !request.Roles.Contains(Roles.Admin))
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]> { ["roles"] = ["OwnAdminRole"] });
                }

                return ToResult(await directory.SetRolesAsync(me, id, request.Roles, ct));
            })
            .RequireAuthorization(Policies.Admin);

        admin.MapPut("/{id:guid}/block", async (Guid id, ClaimsPrincipal caller, AuthService auth, CancellationToken ct) =>
                Guid.TryParse(caller.FindFirstValue(JwtRegisteredClaimNames.Sub), out var me)
                    ? ToResult(await auth.BlockAsync(me, id, ct))
                    : Results.Unauthorized())
            .RequireAuthorization(Policies.Admin);

        admin.MapDelete("/{id:guid}/block", async (Guid id, ClaimsPrincipal caller, AuthService auth, CancellationToken ct) =>
                Guid.TryParse(caller.FindFirstValue(JwtRegisteredClaimNames.Sub), out var me)
                    ? ToResult(await auth.UnblockAsync(me, id, ct))
                    : Results.Unauthorized())
            .RequireAuthorization(Policies.Admin);

        // Saying yes is giving the role.
        admin.MapDelete("/{id:guid}/annotator-request", async (Guid id, ClaimsPrincipal caller, IUserDirectory directory, CancellationToken ct) =>
                !Guid.TryParse(caller.FindFirstValue(JwtRegisteredClaimNames.Sub), out var me) ? Results.Unauthorized()
                    : await directory.DeclineAnnotatorAsync(me, id, ct) ? Results.NoContent() : Results.NotFound())
            .RequireAuthorization(Policies.Admin);

        app.MapAdminJournal<IdentityDb>();

        app.MapAdminStats<IUserDirectory>(async (directory, since, ct) =>
        {
            var stats = await directory.StatsAsync(since, ct);
            var counters = new Dictionary<string, long>(StringComparer.Ordinal)
            {
                ["users"] = stats.Users,
                ["confirmed"] = stats.Confirmed,
                ["admins"] = stats.ByRole.GetValueOrDefault(Roles.Admin),
                ["support"] = stats.ByRole.GetValueOrDefault(Roles.Support),
                ["annotators"] = stats.ByRole.GetValueOrDefault(Roles.Annotator),
                ["blocked"] = stats.Blocked,
                ["annotatorRequests"] = stats.AnnotatorRequests,
                [DeadLetters.Counter] = stats.FailedEvents,
            };
            return (counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset, long)>>
            {
                ["registrations"] = [.. stats.RegisteredSince.Select(at => (at, 1L))],
            });
        });
    }

    private static async Task<IResult> RequestAnnotatorAsync(ClaimsPrincipal principal, IUserAccounts users, bool wanted, CancellationToken ct) =>
        !Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id) ? Results.Unauthorized()
            : await users.RequestAnnotatorAsync(id, wanted, ct) ? Results.NoContent() : Results.NotFound();

    private static IResult ToResult(AuthError error) => error switch
    {
        AuthError.None => Results.NoContent(),
        AuthError.OwnAccount => Results.ValidationProblem(new Dictionary<string, string[]> { ["user"] = [nameof(AuthError.OwnAccount)] }),
        AuthError.NotAdmin => Results.Forbid(),
        _ => Results.NotFound(),
    };

    private static IResult ToResult(SetRolesOutcome outcome) => outcome switch
    {
        SetRolesOutcome.Updated => Results.NoContent(),
        SetRolesOutcome.UserNotFound => Results.NotFound(),
        SetRolesOutcome.Conflict => Results.Conflict(),
        SetRolesOutcome.NotAdmin => Results.Forbid(),
        _ => Results.ValidationProblem(new Dictionary<string, string[]> { ["roles"] = [outcome.ToString()] }),
    };

    private static UserResponse ToResponse(UserAccount a) => new(a.Id, a.Email, a.DisplayName, a.PreferredLanguage, a.Roles, a.Blocked, a.RegisteredAt, a.AnnotatorRequest?.ToString());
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
