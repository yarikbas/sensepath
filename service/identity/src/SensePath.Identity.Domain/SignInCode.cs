namespace SensePath.Identity.Domain;

/// <summary>
/// The spoken password of one letter. Its id stays in the browser that asked for the letter, so the words
/// confirm that device and no other. Only a hash of the words is stored.
/// </summary>
public sealed class SignInCode
{
    /// <summary>After this many tries a new letter is needed.</summary>
    public const int MaxAttempts = 5;

    private SignInCode()
    {
    }

    public Guid Id { get; private set; }

    public Guid UserId { get; private set; }

    public string CodeHash { get; private set; } = string.Empty;

    public DateTimeOffset ExpiresAt { get; private set; }

    public int Attempts { get; private set; }

    public LetterPurpose Purpose { get; private set; }

    /// <summary>
    /// The password typed at the registration that sent this letter; null for other letters. It becomes the password
    /// of the account only with the words, because only they prove whose mailbox it is.
    /// </summary>
    public string? PasswordHash { get; private set; }

    /// <summary>The name typed there, which becomes the name of the account in the same way.</summary>
    public string? DisplayName { get; private set; }

    /// <summary>The language the site was in there.</summary>
    public string? PreferredLanguage { get; private set; }

    public static SignInCode Issue(
        Guid id, Guid userId, string codeHash, DateTimeOffset now, TimeSpan lifetime, LetterPurpose purpose,
        string? passwordHash = null, string? displayName = null, string? preferredLanguage = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(codeHash);
        return new SignInCode
        {
            Id = id,
            UserId = userId,
            CodeHash = codeHash,
            ExpiresAt = now.Add(lifetime),
            Purpose = purpose,
            PasswordHash = passwordHash,
            DisplayName = displayName,
            PreferredLanguage = preferredLanguage,
        };
    }
}
