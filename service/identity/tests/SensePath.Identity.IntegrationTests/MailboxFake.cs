using System.Collections.Concurrent;
using System.Text.RegularExpressions;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.IntegrationTests;

/// <summary>Replaces SMTP in API tests: keeps every letter so tests can follow the confirmation link.</summary>
public sealed partial class MailboxFake : IEmailSender
{
    private readonly ConcurrentQueue<EmailMessage> _sent = new();

    public Task SendAsync(EmailMessage message, CancellationToken cancellationToken)
    {
        _sent.Enqueue(message);
        return Task.CompletedTask;
    }

    public IReadOnlyList<EmailMessage> LettersTo(string email) =>
        [.. _sent.Where(m => string.Equals(m.To, email, StringComparison.OrdinalIgnoreCase))];

    /// <summary>The userId and token from the newest confirmation link sent to <paramref name="email"/>.</summary>
    public (Guid UserId, string Token) LastConfirmationLink(string email)
    {
        var letter = LettersTo(email)[^1];
        var match = LinkPattern().Match(letter.TextBody);
        match.Success.ShouldBeTrue($"no confirmation link in: {letter.TextBody}");
        return (Guid.Parse(match.Groups["user"].Value), Uri.UnescapeDataString(match.Groups["token"].Value));
    }

    [GeneratedRegex(@"confirm-email\?userId=(?<user>[0-9a-f-]+)&token=(?<token>[^\s]+)")]
    private static partial Regex LinkPattern();
}
