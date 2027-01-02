using SensePath.Catalog.Application;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

public sealed record StarterClassResponse(Guid Id, string Key, string Name, int Photos, Uri? PreviewUrl);

public sealed record StarterResponse(Guid DatasetId, string Name, string? Description, bool Ready, int Photos, IReadOnlyList<StarterClassResponse> Classes);

public sealed record StarterPhotoResponse(
    Guid Id, Uri? ThumbnailUrl, IReadOnlyList<Guid> ClassIds, string Source, string? Author, Uri Page, string License, Uri LicenseUrl);

public sealed record StarterPhotoPage(IReadOnlyList<StarterPhotoResponse> Items, int Total, int Page, int PageSize);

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

        starter.MapGet("/photos", async (int? page, StarterService service, CancellationToken ct) =>
        {
            var number = Math.Clamp(page ?? 1, 1, 100_000);
            var found = await service.PhotosAsync(number, ct);
            return new StarterPhotoPage(
                [.. found.Items.Select(p => new StarterPhotoResponse(
                    p.Id, p.ThumbnailUrl, p.ClassIds, p.Credit.Source, p.Credit.Author, p.Credit.Page, p.Credit.License, p.Credit.LicenseUrl))],
                found.Total,
                number,
                StarterService.CreditsPageSize);
        });
    }
}
