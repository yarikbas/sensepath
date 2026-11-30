namespace SensePath.Identity.Application.Auth;

public sealed class AuthOptions
{
    public const string SectionName = "Auth";

    public TimeSpan RefreshTokenLifetime { get; set; } = TimeSpan.FromDays(30);

    /// <summary>Web page that receives the confirmation link (the web app's /confirm-email route).</summary>
    public Uri ConfirmEmailUrl { get; set; } = new("http://localhost:4200/confirm-email");
}
