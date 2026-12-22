namespace SensePath.Identity.Application.Auth;

public sealed class AuthOptions
{
    public const string SectionName = "Auth";

    public TimeSpan RefreshTokenLifetime { get; set; } = TimeSpan.FromDays(30);

    /// <summary>Web page that receives the confirmation link (the web app's /confirm-email route).</summary>
    public Uri ConfirmEmailUrl { get; set; } = new("http://localhost:4200/confirm-email");

    /// <summary>
    /// Emails that register as admin, so a new site gets its first admin without database access
    /// (they still have to confirm the email before signing in). Usually one address, set at deploy time.
    /// </summary>
    public IList<string> AdminEmails { get; } = [];
}
