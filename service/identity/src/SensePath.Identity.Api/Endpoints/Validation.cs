using System.Net.Mail;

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

        if (string.IsNullOrEmpty(request.Password))
        {
            errors["password"] = ["PasswordRequired"];
        }

        if (request.PreferredLanguage is not null && !SupportedLanguages.Contains(request.PreferredLanguage))
        {
            errors["preferredLanguage"] = ["UnsupportedLanguage"];
        }

        return errors;
    }
}
