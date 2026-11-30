using Microsoft.AspNetCore.Identity;

namespace SensePath.Identity.Infrastructure.Users;

public sealed class ApplicationUser : IdentityUser<Guid>
{
    public string DisplayName { get; set; } = string.Empty;

    /// <summary>BCP 47 language tag for UI and device speech, e.g. "uk".</summary>
    public string PreferredLanguage { get; set; } = "uk";

    public DateTimeOffset RegisteredAt { get; set; }
}
