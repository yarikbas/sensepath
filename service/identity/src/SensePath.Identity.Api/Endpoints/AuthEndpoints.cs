using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;

namespace SensePath.Identity.Api.Endpoints;

/// <param name="Roles">What the person will do on the site: "user" (default), "helper" or both.</param>
public sealed record RegisterRequest(string Email, string DisplayName, string? PreferredLanguage = null, IReadOnlyCollection<string>? Roles = null);

public sealed record LoginRequest(string Email, string Password);

public sealed record RefreshRequest(string RefreshToken);

public sealed record SetPasswordRequest(Guid UserId, string? Token = null, string? Password = null);

public sealed record SendLinkRequest(string Email);

public sealed record TokenResponse(
    string AccessToken,
    DateTimeOffset AccessTokenExpiresAt,
    string RefreshToken,
    DateTimeOffset RefreshTokenExpiresAt,
    string TokenType = "Bearer");

internal static class AuthEndpoints
{
    public static RouteGroupBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/auth").WithTags("Auth");

        group.MapPost("/register", async (RegisterRequest request, AuthService auth, CancellationToken ct) =>
        {
            var errors = Validation.Register(request);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            var result = await auth.RegisterAsync(
                new NewUser(request.Email.Trim(), request.DisplayName.Trim(), request.PreferredLanguage ?? "uk", request.Roles),
                ct);
            // 202: the letter is on its way. The answer is the same for an address that is already registered.
            return result.Succeeded
                ? Results.Accepted()
                : Results.ValidationProblem(new Dictionary<string, string[]> { ["registration"] = [.. result.Errors] });
        });

        group.MapPost("/set-password", async (SetPasswordRequest request, AuthService auth, CancellationToken ct) =>
        {
            var result = await auth.SetPasswordAsync(request.UserId, request.Token ?? string.Empty, request.Password ?? string.Empty, ct);
            return result.Error switch
            {
                AuthError.None => Results.Ok(ToResponse(result.Tokens!)),
                AuthError.PasswordRejected => Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = [.. result.Details] }),
                _ => Results.ValidationProblem(new Dictionary<string, string[]> { ["link"] = [nameof(AuthError.InvalidLink)] }),
            };
        });

        group.MapPost("/send-link", async (SendLinkRequest request, AuthService auth, CancellationToken ct) =>
        {
            if (!string.IsNullOrWhiteSpace(request.Email))
            {
                await auth.SendLinkAsync(request.Email.Trim(), ct);
            }

            // Same answer whether or not the account exists, so nobody can probe for addresses.
            return Results.Accepted();
        });

        group.MapPost("/login", async (LoginRequest request, AuthService auth, CancellationToken ct) =>
        {
            var result = await auth.LoginAsync(request.Email.Trim(), request.Password, ct);
            return result.Error switch
            {
                AuthError.None => Results.Ok(ToResponse(result.Tokens!)),
                AuthError.AccountBlocked => Results.StatusCode(StatusCodes.Status403Forbidden),
                _ => Results.Unauthorized(),
            };
        });

        group.MapPost("/refresh", async (RefreshRequest request, AuthService auth, CancellationToken ct) =>
        {
            var result = await auth.RefreshAsync(request.RefreshToken, ct);
            return result.Error switch
            {
                AuthError.None => Results.Ok(ToResponse(result.Tokens!)),
                // Not a sign-out: another tab of the same person is already receiving the new tokens.
                AuthError.RefreshInProgress => Results.Conflict(),
                _ => Results.Unauthorized(),
            };
        });

        group.MapPost("/logout", async (RefreshRequest request, AuthService auth, CancellationToken ct) =>
        {
            await auth.LogoutAsync(request.RefreshToken, ct);
            return Results.NoContent();
        });

        return group;
    }

    private static TokenResponse ToResponse(TokenPair tokens) =>
        new(tokens.AccessToken, tokens.AccessTokenExpiresAt, tokens.RefreshToken, tokens.RefreshTokenExpiresAt);
}
