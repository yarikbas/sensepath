using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

public sealed record StarterClassResponse(Guid Id, string Key, string Name, int Photos, Uri? PreviewUrl);

public sealed record StarterResponse(Guid DatasetId, string Name, string? Description, bool Ready, int Photos, IReadOnlyList<StarterClassResponse> Classes);

public sealed record StarterPhotoResponse(
    Guid Id, Uri? ThumbnailUrl, IReadOnlyList<Guid> ClassIds, string Source, string? Author, Uri Page, string License, Uri LicenseUrl);

public sealed record CopyStarterRequest(string Name, IReadOnlyCollection<Guid> ClassIds);

/// <summary>The ready-made dataset (see <see cref="StarterService"/>).</summary>
internal static class StarterEndpoints
{
    public static void MapStarterEndpoints(this IEndpointRouteBuilder app)
    {
        var starter = app.MapGroup("/starter").RequireAnyRole(SiteRoles.Helper).WithTags("Starter");

        starter.MapGet("/", async (StarterService service, CancellationToken ct) =>
        {
            var s = await service.SummaryAsync(ct);
            return new StarterResponse(
                s.Dataset.Id,
                s.Dataset.Name,
                s.Dataset.Description,
                s.Dataset.Status == Domain.DatasetStatus.Ready,
                s.Photos,
                [.. s.Classes.Select(c => new StarterClassResponse(c.Class.Id, c.Class.Key, c.Class.Name, c.Photos, c.PreviewUrl))]);
        });

        starter.MapGet("/photos", async (StarterService service, CancellationToken ct) =>
            (await service.PhotosAsync(ct)).Select(p => new StarterPhotoResponse(
                p.Photo.Id, p.ThumbnailUrl, p.ClassIds, p.Photo.Source, p.Photo.Author, p.Photo.Page, p.Photo.License, p.Photo.LicenseUrl)));

        starter.MapPost("/copy", async (CopyStarterRequest request, ClaimsPrincipal user, StarterService service, CatalogService catalog, CancellationToken ct) =>
        {
            var copy = await service.CopyAsync(user.ToCaller(), request.Name, request.ClassIds ?? [], ct);
            return Results.Created($"/datasets/{copy.Id}", await DatasetEndpoints.ToResponseAsync(copy, catalog, ct));
        });
    }
}
