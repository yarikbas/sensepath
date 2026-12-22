namespace SensePath.Identity.Application.Auth;

public sealed class AuthOptions
{
    public const string SectionName = "Auth";

    public TimeSpan RefreshTokenLifetime { get; set; } = TimeSpan.FromDays(30);

    /// <summary>Web page that receives the link from a letter (the web app's /set-password route).</summary>
    public Uri SetPasswordUrl { get; set; } = new("http://localhost:4200/set-password");

    /// <summary>
    /// Emails that register as admin, so a new site gets its first admin without database access
    /// (the password is set through a letter, so only the owner of the mailbox gets in). Usually one address, set at deploy time.
    /// </summary>
    public IList<string> AdminEmails { get; } = [];
}
