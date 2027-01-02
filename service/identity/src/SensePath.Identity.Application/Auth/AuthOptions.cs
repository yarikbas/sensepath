namespace SensePath.Identity.Application.Auth;

public sealed class AuthOptions
{
    public const string SectionName = "Auth";

    public TimeSpan RefreshTokenLifetime { get; set; } = TimeSpan.FromDays(30);

    /// <summary>How long a used refresh token still works when nobody has used the one given for it: that answer was lost.</summary>
    public TimeSpan LostAnswerGrace { get; set; } = TimeSpan.FromMinutes(1);

    /// <summary>How long the spoken password of a letter works.</summary>
    public TimeSpan CodeLifetime { get; set; } = TimeSpan.FromMinutes(15);

    /// <summary>
    /// Emails that register as admin, so a new site gets its first admin without database access
    /// (the way in is a letter, so only the owner of the mailbox gets in). Usually one address, set at deploy time.
    /// </summary>
    public IList<string> AdminEmails { get; } = [];
}
