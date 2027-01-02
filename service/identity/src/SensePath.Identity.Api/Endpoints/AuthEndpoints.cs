using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;

namespace SensePath.Identity.Api.Endpoints;

public sealed record RegisterRequest(string Email, string DisplayName, string Password, string? PreferredLanguage = null);

public sealed record LoginRequest(string Email, string Password);

public sealed record ResendLoginRequest(Guid CodeId);

public sealed record RefreshRequest(string RefreshToken);

public sealed record SendCodeRequest(string Email);

/// <summary>The letter is on its way; <paramref name="CodeId"/> goes back together with its words.</summary>
public sealed record CodeSentResponse(Guid CodeId);

public sealed record ConfirmCodeRequest(Guid CodeId, string? Code = null);

public sealed record SetPasswordRequest(Guid CodeId, string? Code = null, string? Password = null);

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
                new NewUser(request.Email.Trim(), request.DisplayName.Trim(), request.PreferredLanguage ?? "uk", request.Password),
                ct);
            // 202: the letter is on its way. The answer is the same for an address that is already registered.
            return result.Succeeded
                ? Results.Accepted(value: new CodeSentResponse(result.CodeId))
                : result.LetterLimit ? LoginResponse(new LoginResult(Guid.Empty, AuthError.LetterLimit))
                : Results.ValidationProblem(new Dictionary<string, string[]> { ["registration"] = [.. result.Errors] });
        });

        group.MapPost("/set-password", async (SetPasswordRequest request, AuthService auth, CancellationToken ct) =>
        {
            var result = await auth.SetPasswordAsync(request.CodeId, request.Code ?? string.Empty, request.Password ?? string.Empty, ct);
            return result.Error switch
            {
                AuthError.None => Results.NoContent(),
                AuthError.PasswordRejected => Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = [.. result.Details] }),
                _ => Results.ValidationProblem(InvalidCode),
            };
        });

        // Same answer whether or not the account exists, so nobody can probe for addresses.
        group.MapPost("/code", async (SendCodeRequest request, AuthService auth, CancellationToken ct) =>
            LoginResponse(await auth.SendCodeAsync(request.Email.Trim(), ct)));

        group.MapPost("/code/confirm", async (ConfirmCodeRequest request, AuthService auth, CancellationToken ct) =>
        {
            var result = await auth.ConfirmAsync(request.CodeId, request.Code ?? string.Empty, ct);
            return result.Succeeded ? Results.Ok(ToResponse(result.Tokens!)) : Results.ValidationProblem(InvalidCode);
        });

        group.MapPost("/login", async (LoginRequest request, HttpContext http, AuthService auth, CancellationToken ct) =>
            string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrEmpty(request.Password)
                ? Results.Unauthorized()
                : LoginResponse(await auth.LoginAsync(request.Email.Trim(), request.Password, PlaceOf(http), ct)));

        group.MapPost("/login/resend", async (ResendLoginRequest request, AuthService auth, CancellationToken ct) =>
            LoginResponse(await auth.ResendLoginAsync(request.CodeId, ct)));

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

    /// <summary>Wrong words, too many tries, too old or used: the person cannot do anything different about them.</summary>
    internal static Dictionary<string, string[]> InvalidCode => new() { ["code"] = [nameof(AuthError.InvalidCode)] };

    /// <summary>The gateway writes the address of the client into this header itself, so a client cannot make one up.</summary>
    private static string PlaceOf(HttpContext http) =>
        http.Request.Headers["X-Forwarded-For"].ToString() is { Length: > 0 } client
            ? client
            : http.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    internal static IResult LoginResponse(LoginResult result) => result.Error switch
    {
        AuthError.None => Results.Accepted(value: new CodeSentResponse(result.CodeId)),
        AuthError.AccountBlocked => Results.StatusCode(StatusCodes.Status403Forbidden),
        // The code tells the two apart: one ends in an hour, the other with a new password.
        AuthError.LetterLimit or AuthError.TooManyAttempts => Results.Problem(
            statusCode: StatusCodes.Status429TooManyRequests,
            extensions: new Dictionary<string, object?> { ["code"] = result.Error.ToString() }),
        AuthError.AccountNotFound => Results.NotFound(),
        AuthError.InvalidCode => Results.ValidationProblem(InvalidCode),
        _ => Results.Unauthorized(),
    };

    private static TokenResponse ToResponse(TokenPair tokens) =>
        new(tokens.AccessToken, tokens.AccessTokenExpiresAt, tokens.RefreshToken, tokens.RefreshTokenExpiresAt);
}
