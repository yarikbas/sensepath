using System.Net.Mail;

namespace SensePath.Identity.Api.Endpoints;

internal static class Validation
{
    private static readonly HashSet<string> SupportedLanguages = new(StringComparer.OrdinalIgnoreCase) { "uk", "en" };

    public static Dictionary<string, string[]> Register(RegisterRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.Email) || !IsAddress(request.Email.Trim()))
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

        if (request.PreferredLanguage is not null && !IsLanguage(request.PreferredLanguage))
        {
            errors["preferredLanguage"] = ["UnsupportedLanguage"];
        }

        return errors;
    }

    public static bool IsLanguage(string? language) => language is not null && SupportedLanguages.Contains(language);

    /// <summary>Nobody gets a letter at an address like "olena@gmail": a part after a dot is missing.</summary>
    private static bool IsAddress(string email) =>
        MailAddress.TryCreate(email, out var address) && address.Address == email
        && address.Host.LastIndexOf('.') is > 0 and var dot && address.Host.Length - dot > 2;
}
