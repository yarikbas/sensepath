namespace SensePath.Catalog.Domain;

internal static class Text
{
    public static string Required(string? value, int maxLength, string code)
    {
        var trimmed = value?.Trim();
        return string.IsNullOrEmpty(trimmed) || trimmed.Length > maxLength
            ? throw new DomainException(code, $"Must be 1-{maxLength} characters.")
            : trimmed;
    }

    public static string? Optional(string? value, int maxLength, string code)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            return null;
        }

        return trimmed.Length > maxLength ? throw new DomainException(code, $"Must be at most {maxLength} characters.") : trimmed;
    }
}
