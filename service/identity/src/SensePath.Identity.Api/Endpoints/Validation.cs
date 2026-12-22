using System.Net.Mail;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Api.Endpoints;

internal static class Validation
{
    private static readonly HashSet<string> SupportedLanguages = new(StringComparer.OrdinalIgnoreCase) { "uk", "en" };

    public static Dictionary<string, string[]> Register(RegisterRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.Email) || !MailAddress.TryCreate(request.Email.Trim(), out _))
        {
            errors["email"] = ["InvalidEmail"];
        }

        if (string.IsNullOrWhiteSpace(request.DisplayName) || request.DisplayName.Trim().Length > 100)
        {
            errors["displayName"] = ["InvalidDisplayName"];
        }

        if (request.PreferredLanguage is not null && !SupportedLanguages.Contains(request.PreferredLanguage))
        {
            errors["preferredLanguage"] = ["UnsupportedLanguage"];
        }

        if (request.Roles is not null && (request.Roles.Count == 0 || request.Roles.Any(r => !Roles.SelfChosen.Contains(r))))
        {
            errors["roles"] = ["InvalidRoles"];
        }

        return errors;
    }
}
