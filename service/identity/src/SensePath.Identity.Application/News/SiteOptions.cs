namespace SensePath.Identity.Application.News;

public sealed class SiteOptions
{
    public const string SectionName = "Site";

    /// <summary>Where people open the website, e.g. <c>https://sensepath.example</c>. Without it letters have no links.</summary>
    public string? Url { get; set; }
}
