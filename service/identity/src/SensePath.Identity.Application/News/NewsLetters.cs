using Microsoft.Extensions.Options;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Application.News;

/// <summary>
/// What the person waits for also comes by mail, because they may not be on the site when it happens. Only to an
/// address they have proven, and never to a blocked account.
/// </summary>
public sealed class NewsLetters(IUserAccounts users, IEmailSender email, IOptions<SiteOptions> site)
{
    public Task ModelLearnedAsync(Guid ownerId, Guid configurationId, string name, bool demo, CancellationToken cancellationToken) =>
        SendAsync(ownerId, account => NewsLetter.ModelLearned(account, name, demo, Link($"configurations/{configurationId}")), cancellationToken);

    public Task SupportAnsweredAsync(Guid ownerId, Guid ticketId, string subject, string answer, CancellationToken cancellationToken) =>
        SendAsync(ownerId, account => NewsLetter.SupportAnswered(account, subject, answer, Link($"support/{ticketId}")), cancellationToken);

    private async Task SendAsync(Guid ownerId, Func<UserAccount, EmailMessage> write, CancellationToken cancellationToken)
    {
        if (await users.FindByIdAsync(ownerId, cancellationToken) is { EmailConfirmed: true, Blocked: false } account)
        {
            await email.SendAsync(write(account), cancellationToken);
        }
    }

    private string? Link(string path) => string.IsNullOrWhiteSpace(site.Value.Url) ? null : $"{site.Value.Url.TrimEnd('/')}/{path}";
}
