namespace SensePath.Identity.Application.Abstractions;

public sealed record UserAccount(
    Guid Id,
    string Email,
    string DisplayName,
    string PreferredLanguage,
    IReadOnlyList<string> Roles,
    bool EmailConfirmed,
    bool Blocked = false);

/// <param name="Roles">What the person will do on the site, from <c>Roles.SelfChosen</c>.</param>
public sealed record NewUser(string Email, string DisplayName, string PreferredLanguage, IReadOnlyCollection<string>? Roles = null);

public sealed record AccountResult(UserAccount? Account, IReadOnlyList<string> Errors)
{
    public bool Succeeded => Account is not null;

    public static AccountResult Success(UserAccount account) => new(account, []);

    public static AccountResult Failure(params string[] errors) => new(null, errors);
}

/// <summary>Port to the user store (ASP.NET Core Identity in infrastructure).</summary>
public interface IUserAccounts
{
    /// <summary>Creates an account without a password.</summary>
    Task<AccountResult> RegisterAsync(NewUser user, IReadOnlyCollection<string> roles, CancellationToken cancellationToken);

    /// <summary>Returns the account when the credentials are valid and the account is not locked out.</summary>
    Task<UserAccount?> FindByCredentialsAsync(string email, string password, CancellationToken cancellationToken);

    Task<UserAccount?> FindByIdAsync(Guid userId, CancellationToken cancellationToken);

    Task<UserAccount?> FindByEmailAsync(string email, CancellationToken cancellationToken);

    /// <summary>Creates a single-use, URL-safe token that lets the owner of the mailbox set a password.</summary>
    Task<string> CreatePasswordTokenAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>
    /// Sets the password, confirms the email and lifts a lockout: whoever holds the token has read the letter.
    /// Fails with the codes of the broken password rules, or with no codes when the token is invalid, used or expired.
    /// </summary>
    Task<AccountResult> SetPasswordAsync(Guid userId, string token, string password, CancellationToken cancellationToken);

    /// <summary>Blocks the account from <paramref name="since"/>, or unblocks it when null. False when there is no such account.</summary>
    Task<bool> SetBlockedAsync(Guid userId, DateTimeOffset? since, CancellationToken cancellationToken);

    /// <summary>Deletes the account with its roles and sessions.</summary>
    Task DeleteAsync(Guid userId, CancellationToken cancellationToken);
}
