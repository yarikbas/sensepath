namespace SensePath.Training.Domain;

/// <summary>What a model is for. People look for a model by it, so there are only as many as one can remember by ear.</summary>
public enum ModelPurpose
{
    General = 0,
    Kitchen = 1,
    Home = 2,
    Yard = 3,
    Shop = 4,
}

/// <summary>Rules for the texts people give to a model. Others will see and hear them.</summary>
public static class ModelCard
{
    public const int MaxNameLength = 60;
    public const int MaxAuthorLength = 50;

    /// <summary>Nobody but the service itself may sign like this.</summary>
    private const string Service = "sensepath";

    public static string Name(string? text) =>
        Clean(text, MaxNameLength) ?? throw new DomainException("InvalidModelName", $"Model name is required (up to {MaxNameLength} characters).");

    /// <summary>
    /// The name a person chooses to be seen under; it need not be the one of the account. An address is refused:
    /// it would be published by mistake.
    /// </summary>
    public static string Author(string? text)
    {
        var author = Clean(text, MaxAuthorLength);
        return author is null || author.Contains('@', StringComparison.Ordinal) || author.Contains(Service, StringComparison.OrdinalIgnoreCase)
            ? throw new DomainException("InvalidAuthor", $"Author is required (up to {MaxAuthorLength} characters, no e-mail address, not the service).")
            : author;
    }

    private static string? Clean(string? text, int max)
    {
        var clean = string.Join(' ', (text ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return clean.Length == 0 || clean.Length > max || clean.Any(char.IsControl) ? null : clean;
    }
}
