using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Abstractions;

/// <summary>
/// Limits letters per account, so nobody can flood a stranger's mailbox through the site. Every purpose has its own
/// share: a stranger can ask for letters about a new password, and that must not take the owner's letters for signing in.
/// </summary>
public interface ILetterQuota
{
    /// <summary>False when the account has already received its share of such letters for now.</summary>
    bool TryTake(Guid userId, LetterPurpose purpose);

    /// <summary>
    /// The letters that anybody may ask for, counted by the address that was typed, whether or not it has an account.
    /// So the refusal tells nothing about accounts, and the browser keeps the words it already has.
    /// </summary>
    bool TryTakeForAddress(string email);
}
