using Microsoft.AspNetCore.Identity;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Infrastructure.Users;

public sealed class ApplicationUser : IdentityUser<Guid>
{
    public string DisplayName { get; set; } = string.Empty;

    /// <summary>BCP 47 language tag for UI and device speech, e.g. "uk".</summary>
    public string PreferredLanguage { get; set; } = "uk";

    public DateTimeOffset RegisteredAt { get; set; }

    /// <summary>
    /// When an admin blocked the account; null for everybody else. Not the lockout of ASP.NET Core Identity, which
    /// comes from wrong passwords and which a new password lifts.
    /// </summary>
    public DateTimeOffset? BlockedAt { get; set; }

    /// <summary><c>null</c>: never asked, or was given the role.</summary>
    public AnnotatorRequest? AnnotatorRequest { get; set; }
}
