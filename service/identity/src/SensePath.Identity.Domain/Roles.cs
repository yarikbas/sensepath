namespace SensePath.Identity.Domain;

/// <summary>Application roles. Names are stable identifiers used in tokens.</summary>
public static class Roles
{
    public const string User = "user";
    public const string Helper = "helper";
    public const string Annotator = "annotator";
    public const string Admin = "admin";
    public const string Support = "support";

    public static IReadOnlyList<string> All { get; } = [User, Helper, Annotator, Admin, Support];

    public static bool IsKnown(string role) => All.Contains(role, StringComparer.Ordinal);
}
