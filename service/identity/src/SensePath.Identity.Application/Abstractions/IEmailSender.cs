namespace SensePath.Identity.Application.Abstractions;

public sealed record EmailMessage(string To, string Subject, string TextBody, string HtmlBody);

/// <summary>Port for outgoing email (SMTP adapter: Mailpit locally, any SMTP relay in the cloud).</summary>
public interface IEmailSender
{
    Task SendAsync(EmailMessage message, CancellationToken cancellationToken);
}
