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

    public static SignInCode Issue(Guid id, Guid userId, string codeHash, DateTimeOffset now, TimeSpan lifetime)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(codeHash);
        return new SignInCode { Id = id, UserId = userId, CodeHash = codeHash, ExpiresAt = now.Add(lifetime) };
    }
}
