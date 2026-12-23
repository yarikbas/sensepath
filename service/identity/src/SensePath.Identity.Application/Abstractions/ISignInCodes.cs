namespace SensePath.Identity.Application.Abstractions;

/// <summary>Port: keeps the spoken passwords of letters until they are said, too old or guessed at too often.</summary>
public interface ISignInCodes
{
    /// <summary>
    /// Keeps the hash of a code and returns the id under which it can be used. Without a user nothing is kept, but the
    /// work and the answer are the same, so nobody learns which addresses have an account.
    /// </summary>
    Task<Guid> KeepAsync(Guid? userId, string code, CancellationToken cancellationToken);

    /// <summary>Whose code it is, once: a right code is used up, a wrong one counts as a try. Null when it does not fit.</summary>
    Task<Guid?> TakeAsync(Guid id, string code, CancellationToken cancellationToken);
}
