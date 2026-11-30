namespace SensePath.Identity.Application.Auth;

public sealed class AuthOptions
{
    public const string SectionName = "Auth";

    public TimeSpan RefreshTokenLifetime { get; set; } = TimeSpan.FromDays(30);
}
