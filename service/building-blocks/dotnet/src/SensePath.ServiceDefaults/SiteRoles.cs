using Microsoft.AspNetCore.Builder;

namespace SensePath.ServiceDefaults;

/// <summary>
/// Role names in access tokens (the identity service owns them). What each role may do: <c>docs/architecture.md</c>, section 2.
/// A person can have several.
/// </summary>
public static class SiteRoles
{
    /// <summary>Uses a SensePath device.</summary>
    public const string User = "user";

    /// <summary>Prepares photos and trains models.</summary>
    public const string Helper = "helper";

    /// <summary>Draws boxes on other people's photos.</summary>
    public const string Annotator = "annotator";

    public const string Support = "support";

    public const string Admin = "admin";

    /// <summary>Only for signed-in people with at least one of the roles; everybody else gets 403.</summary>
    public static TBuilder RequireAnyRole<TBuilder>(this TBuilder builder, params string[] roles)
        where TBuilder : IEndpointConventionBuilder =>
        builder.RequireAuthorization(p => p.RequireRole(roles));
}
