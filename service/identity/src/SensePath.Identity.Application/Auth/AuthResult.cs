namespace SensePath.Identity.Application.Auth;

public sealed record TokenPair(
    string AccessToken,
    DateTimeOffset AccessTokenExpiresAt,
    string RefreshToken,
    DateTimeOffset RefreshTokenExpiresAt);

public enum AuthError
{
    None,
    InvalidCredentials,
    InvalidRefreshToken,
    RefreshTokenReused,
    RefreshInProgress,
    RegistrationFailed,
    InvalidCode,
    PasswordRejected,
    AccountNotFound,
    OwnAdminRole,
    AccountBlocked,
    OwnAccount,
}

/// <summary>The id of the code whose letter is on its way; the browser keeps it and shows it together with the words.</summary>
public sealed record RegistrationResult(Guid CodeId, IReadOnlyList<string> Errors)
{
    public bool Succeeded => Errors.Count == 0;
}

public sealed record AuthResult(TokenPair? Tokens, AuthError Error, IReadOnlyList<string> Details)
{
    public bool Succeeded => Tokens is not null;

    public static AuthResult Success(TokenPair tokens) => new(tokens, AuthError.None, []);

    public static AuthResult Failure(AuthError error, params string[] details) => new(null, error, details);
}
