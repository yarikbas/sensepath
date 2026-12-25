using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

public sealed record CreateClassRequest(string Key, string Name);

/// <param name="People">How many people want it recognised.</param>
public sealed record WantedClassResponse(string Name, int People, DateTimeOffset Since);

public sealed record ClassResponse(Guid Id, string Key, string Name, bool Library);

internal static class ClassEndpoints
{
    public static void MapClassEndpoints(this IEndpointRouteBuilder app)
    {
        var classes = app.MapGroup("/classes").RequireAnyRole(SiteRoles.User, SiteRoles.Helper, SiteRoles.Admin).WithTags("Classes");

        classes.MapGet("/", async (ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
            (await catalog.ListClassesAsync(user.ToCaller(), ct)).Select(ToResponse));

        classes.MapPost("/", async (CreateClassRequest request, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
        {
            var created = await catalog.CreateClassAsync(user.ToCaller(), request.Key, request.Name, ct);
            return Results.Created($"/classes/{created.Id}", ToResponse(created));
        });

        app.MapGet("/classes/wanted", async (CatalogService catalog, CancellationToken ct) =>
                (await catalog.WantedClassesAsync(ct)).Select(w => new WantedClassResponse(w.Name, w.People, w.Since)))
            .RequireAnyRole(SiteRoles.Annotator, SiteRoles.Admin)
            .WithTags("Classes");

        classes.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
        {
            await catalog.DeleteClassAsync(user.ToCaller(), id, ct);
            return Results.NoContent();
        });
    }

    internal static ClassResponse ToResponse(ObjectClass c) => new(c.Id, c.Key, c.Name, c.IsLibrary);
}
