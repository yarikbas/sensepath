namespace SensePath.Identity.Application.Abstractions;

/// <summary>
/// Limits guesses at a password. They are counted for an address and the place they come from, so a stranger who
/// guesses does not lock the owner out. Whether the address has an account makes no difference.
/// </summary>
public interface ILoginAttempts
{
    /// <summary>Counts a try. False when there were too many and the password must not even be looked at.</summary>
    bool TryStart(string email, string place);

    /// <summary>The password was right: the count for this place starts again.</summary>
    void Succeeded(string email, string place);

    /// <summary>The person has read a letter and set a new password: the count starts again everywhere.</summary>
    void Forget(string email);
}
