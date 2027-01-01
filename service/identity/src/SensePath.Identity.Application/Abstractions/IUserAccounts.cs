using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Abstractions;

public sealed record UserAccount(
    Guid Id,
    string Email,
    string DisplayName,
    string PreferredLanguage,
    IReadOnlyList<string> Roles,
    bool EmailConfirmed,
    bool Blocked = false,
    DateTimeOffset RegisteredAt = default,
    AnnotatorRequest? AnnotatorRequest = null);

public sealed record NewUser(string Email, string DisplayName, string PreferredLanguage, string Password);

public sealed record AccountResult(UserAccount? Account, IReadOnlyList<string> Errors)
{
    public bool Succeeded => Account is not null;

    public static AccountResult Success(UserAccount account) => new(account, []);

    public static AccountResult Failure(params string[] errors) => new(null, errors);
}

/// <summary>Port to the user store (ASP.NET Core Identity in infrastructure).</summary>
public interface IUserAccounts
{
    /// <summary>Creates an account. Nobody gets in before the words of its letter are said.</summary>
    Task<AccountResult> RegisterAsync(NewUser user, string initialRole, CancellationToken cancellationToken);

    /// <summary>Returns the account when the credentials are valid.</summary>
    Task<UserAccount?> FindByCredentialsAsync(string email, string password, CancellationToken cancellationToken);

    Task<UserAccount?> FindByIdAsync(Guid userId, CancellationToken cancellationToken);

    Task<UserAccount?> FindByEmailAsync(string email, CancellationToken cancellationToken);

    /// <summary>Remembers that the person reads mail at the address. Null when the account is gone.</summary>
    Task<UserAccount?> ConfirmEmailAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>The language of the letters to the person; the site speaks it too. False when the account is gone.</summary>
    Task<bool> SetLanguageAsync(Guid userId, string language, CancellationToken cancellationToken);

    /// <summary>The codes of the rules a password breaks; empty when it is good.</summary>
    Task<IReadOnlyList<string>> BrokenPasswordRulesAsync(string password, CancellationToken cancellationToken);

    /// <summary>Sets the password and confirms the email, for somebody who has read the letter.</summary>
    Task<UserAccount?> SetPasswordAsync(Guid userId, string password, CancellationToken cancellationToken);

    /// <summary>
    /// The person who registered has read the letter: the password, the name and the language typed at that registration
    /// become those of the account, also when the account was there before. Every other letter stops working.
    /// </summary>
    Task<UserAccount?> AcceptRegistrationAsync(Guid userId, TypedRegistration registration, CancellationToken cancellationToken);

    /// <summary>
    /// Takes the account's row lock for a block/unblock transition and returns whether the account exists. A
    /// concurrent block and unblock serialize here, so the timestamp the caller reads next orders the two the way
    /// they commit; without it a block could stamp a time older than an unblock that committed while it waited,
    /// and every service would then treat the block as stale and keep the owner's device and computer keys usable.
    /// </summary>
    Task<bool> LockForTransitionAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>
    /// Whether the person is an admin who is not blocked. Changes that admins make to people wait for one another here
    /// until the caller's transaction ends, so two admins cannot shut each other out and leave the site without one.
    /// </summary>
    Task<bool> LockAsAdminAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Blocks the account from <paramref name="since"/>, or unblocks it when null. False when there is no such account.</summary>
    Task<bool> SetBlockedAsync(Guid userId, DateTimeOffset? since, CancellationToken cancellationToken);

    /// <summary>
    /// The person asks to become an annotator, or takes the request back when <paramref name="wanted"/> is false.
    /// Changes nothing for somebody who is one already.
    /// </summary>
    Task<bool> RequestAnnotatorAsync(Guid userId, bool wanted, CancellationToken cancellationToken);

    /// <summary>Remembers in the admin journal what happened to the account. The caller saves.</summary>
    Task RecordAsync(Guid adminId, string kind, Guid userId, CancellationToken cancellationToken);

    /// <summary>Deletes the account with its roles and sessions.</summary>
    Task DeleteAsync(Guid userId, CancellationToken cancellationToken);
}
