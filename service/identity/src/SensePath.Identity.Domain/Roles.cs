namespace SensePath.Identity.Domain;

/// <summary>Application roles. Names are stable identifiers used in tokens.</summary>
public static class Roles
{
    /// <summary>Uses a SensePath device.</summary>
    public const string User = "user";

    /// <summary>Prepares photos and trains models.</summary>
    public const string Helper = "helper";

    /// <summary>Draws boxes on other people's photos.</summary>
    public const string Annotator = "annotator";

    public const string Admin = "admin";
    public const string Support = "support";

    public static IReadOnlyList<string> All { get; } = [User, Helper, Annotator, Admin, Support];

    /// <summary>What a person does on the site is their own choice; the other roles are given by an admin.</summary>
    public static IReadOnlyList<string> SelfChosen { get; } = [User, Helper];

    public static bool IsKnown(string role) => All.Contains(role, StringComparer.Ordinal);
}
