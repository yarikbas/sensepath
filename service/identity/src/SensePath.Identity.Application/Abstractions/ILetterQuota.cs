namespace SensePath.Identity.Application.Abstractions;

/// <summary>Limits letters per account, so nobody can flood a stranger's mailbox through the site.</summary>
public interface ILetterQuota
{
    /// <summary>False when the account has already received its share of letters for now.</summary>
    bool TryTake(Guid userId);
}
