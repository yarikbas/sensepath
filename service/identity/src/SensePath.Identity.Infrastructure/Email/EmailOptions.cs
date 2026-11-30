namespace SensePath.Identity.Infrastructure.Email;

public sealed class EmailOptions
{
    public const string SectionName = "Email";

    public string SmtpHost { get; set; } = "localhost";

    /// <summary>1025 = Mailpit's SMTP port. Use 587 (STARTTLS) for a real relay.</summary>
    public int SmtpPort { get; set; } = 1025;

    /// <summary>None for the local mail catcher; StartTls or SslOnConnect for real relays.</summary>
    public string Security { get; set; } = "None";

    public string? Username { get; set; }

    public string? Password { get; set; }

    public string FromAddress { get; set; } = "no-reply@sensepath.local";

    public string FromName { get; set; } = "SensePath";
}
