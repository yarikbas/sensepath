using System.Collections.Concurrent;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.IntegrationTests;

/// <summary>Replaces SMTP in API tests: keeps every letter so tests can say its words.</summary>
public sealed class MailboxFake : IEmailSender
{
    private readonly ConcurrentQueue<EmailMessage> _sent = new();

    public Task SendAsync(EmailMessage message, CancellationToken cancellationToken)
    {
        _sent.Enqueue(message);
        return Task.CompletedTask;
    }

    public IReadOnlyList<EmailMessage> LettersTo(string email) =>
        [.. _sent.Where(m => string.Equals(m.To, email, StringComparison.OrdinalIgnoreCase))];

    /// <summary>The words of the newest letter sent to <paramref name="email"/>.</summary>
    public string LastCode(string email) => LettersTo(email)[^1].Subject.Split(": ")[1];
}
