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

    /// <summary>The caller is not an admin any more, whatever their token still says.</summary>
    NotAdmin,
    LetterLimit,
    TooManyAttempts,
}

public sealed record PasswordResult(AuthError Error, IReadOnlyList<string> Details);

public sealed record LoginResult(Guid CodeId, AuthError Error = AuthError.None);

/// <summary>The id of the code whose letter is on its way; the browser keeps it and shows it together with the words.</summary>
public sealed record RegistrationResult(Guid CodeId, IReadOnlyList<string> Errors, bool LetterLimit = false)
{
    public bool Succeeded => Errors.Count == 0 && !LetterLimit;
}

public sealed record AuthResult(TokenPair? Tokens, AuthError Error, IReadOnlyList<string> Details)
{
    public bool Succeeded => Tokens is not null;

    public static AuthResult Success(TokenPair tokens) => new(tokens, AuthError.None, []);

    public static AuthResult Failure(AuthError error, params string[] details) => new(null, error, details);
}
