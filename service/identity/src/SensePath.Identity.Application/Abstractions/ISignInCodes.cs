using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Abstractions;

/// <summary>What was typed at a registration. It belongs to the account only after the words of the letter are said.</summary>
/// <param name="DisplayName">Null in a letter sent before names were kept with it.</param>
/// <param name="PreferredLanguage">Null in a letter sent before languages were kept with it.</param>
public sealed record TypedRegistration(string PasswordHash, string? DisplayName, string? PreferredLanguage);

/// <summary>Whose letter it is and, after a registration, what was typed there.</summary>
public sealed record LetterOwner(Guid UserId, TypedRegistration? Registration);

/// <summary>Port: keeps the spoken passwords of letters until they are said, too old or guessed at too often.</summary>
public interface ISignInCodes
{
    /// <summary>
    /// Keeps the hash of a code and returns the id under which it can be used. Without a user nothing is kept, but the
    /// work and the answer are the same, so nobody learns which addresses have an account.
    /// </summary>
    Task<Guid> KeepAsync(Guid? userId, string code, LetterPurpose purpose, TypedRegistration? registration, CancellationToken cancellationToken);

    /// <summary>The slow hash of a password, to be kept with a letter.</summary>
    string HashPassword(string password);

    /// <summary>Whose sign-in letter it is, if it can still be used.</summary>
    Task<LetterOwner?> FindSignInAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>The words of this letter work no more.</summary>
    Task RetireAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Whose code it is, once: a right code is used up, a wrong one counts as a try. Null when it does not fit.</summary>
    Task<LetterOwner?> TakeAsync(Guid id, string code, LetterPurpose purpose, CancellationToken cancellationToken);
}
