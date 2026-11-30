namespace SensePath.Identity.Application.Abstractions;

public sealed record UserAccount(
    Guid Id,
    string Email,
    string DisplayName,
    string PreferredLanguage,
    IReadOnlyList<string> Roles,
    bool EmailConfirmed);

public sealed record NewUser(string Email, string Password, string DisplayName, string PreferredLanguage);

public sealed record RegistrationResult(UserAccount? Account, IReadOnlyList<string> Errors)
{
    public bool Succeeded => Account is not null;

    public static RegistrationResult Success(UserAccount account) => new(account, []);

    public static RegistrationResult Failure(params string[] errors) => new(null, errors);
}

/// <summary>Port to the user store (ASP.NET Core Identity in infrastructure).</summary>
public interface IUserAccounts
{
    Task<RegistrationResult> RegisterAsync(NewUser user, string initialRole, CancellationToken cancellationToken);

    /// <summary>Returns the account when the credentials are valid and the account is not locked out.</summary>
    Task<UserAccount?> FindByCredentialsAsync(string email, string password, CancellationToken cancellationToken);

    Task<UserAccount?> FindByIdAsync(Guid userId, CancellationToken cancellationToken);

    Task<UserAccount?> FindByEmailAsync(string email, CancellationToken cancellationToken);

    /// <summary>Creates a single-use, URL-safe token that proves ownership of the email address.</summary>
    Task<string> CreateEmailConfirmationTokenAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Marks the email as confirmed; returns the account, or null when the token is invalid or expired.</summary>
    Task<UserAccount?> ConfirmEmailAsync(Guid userId, string token, CancellationToken cancellationToken);
}
