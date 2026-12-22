using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;

namespace SensePath.Identity.Api.Endpoints;

public sealed record RegisterRequest(string Email, string Password, string DisplayName, string? PreferredLanguage);

public sealed record LoginRequest(string Email, string Password);

public sealed record RefreshRequest(string RefreshToken);

public sealed record ConfirmEmailRequest(Guid UserId, string Token);

public sealed record ResendConfirmationRequest(string Email);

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
                new NewUser(request.Email.Trim(), request.Password, request.DisplayName.Trim(), request.PreferredLanguage ?? "uk"),
                ct);
            // 202: the account exists, but tokens are issued only after the email is confirmed.
            return result.Succeeded
                ? Results.Accepted()
                : Results.ValidationProblem(new Dictionary<string, string[]> { ["registration"] = [.. result.Errors] });
        });

        group.MapPost("/confirm-email", async (ConfirmEmailRequest request, AuthService auth, CancellationToken ct) =>
        {
            var result = await auth.ConfirmEmailAsync(request.UserId, request.Token ?? string.Empty, ct);
            return result.Succeeded
                ? Results.Ok(ToResponse(result.Tokens!))
                : Results.ValidationProblem(new Dictionary<string, string[]> { ["token"] = ["InvalidConfirmationToken"] });
        });

        group.MapPost("/resend-confirmation", async (ResendConfirmationRequest request, AuthService auth, CancellationToken ct) =>
        {
            if (!string.IsNullOrWhiteSpace(request.Email))
            {
                await auth.ResendConfirmationAsync(request.Email.Trim(), ct);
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
                AuthError.EmailNotConfirmed => Results.Problem(
                    statusCode: StatusCodes.Status403Forbidden,
                    title: "Email is not confirmed",
                    extensions: new Dictionary<string, object?> { ["code"] = nameof(AuthError.EmailNotConfirmed) }),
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
