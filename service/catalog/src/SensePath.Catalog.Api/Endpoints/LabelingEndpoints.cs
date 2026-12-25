using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

public sealed record LabelingResponse(Uri Url, int Done, int Total);

/// <summary>A dataset whose photos wait for boxes. <paramref name="Note"/>: why an admin sent it back.</summary>
public sealed record LabelingTaskResponse(Guid Id, string Name, DateTimeOffset UpdatedAt, string? Note);

public sealed record RejectRequest(string Note);

public sealed record BoxResponse(Guid ClassId, double X, double Y, double Width, double Height);

/// <summary>Whom the licence of a ready-made photo tells to name.</summary>
public sealed record PhotoCreditResponse(string Source, string? Author, Uri Page, string License, Uri LicenseUrl);

public sealed record AnnotatedImageResponse(
    Guid Id, string? FileName, Uri? DownloadUrl, int? Width, int? Height, IReadOnlyList<BoxResponse> Boxes, PhotoCreditResponse? Credit = null);

/// <summary>What another tool knows about a photo; replaces the boxes it had.</summary>
public sealed record SaveLabelsRequest(IReadOnlyList<BoxResponse> Boxes, PhotoCreditResponse? Credit = null);

/// <summary>Labeling in the labeling tool, then admin review (see <see cref="LabelingService"/>).</summary>
internal static class LabelingEndpoints
{
    public static void MapLabelingEndpoints(this IEndpointRouteBuilder app)
    {
        var dataset = app.MapGroup("/datasets/{id:guid}").WithTags("Labeling");

        dataset.MapPost("/labeling", async (Guid id, ClaimsPrincipal user, LabelingService labeling, CancellationToken ct) =>
            ToResponse(await labeling.StartAsync(user.ToCaller(), id, ct)))
            .RequireAnyRole(SiteRoles.Helper);

        dataset.MapGet("/labeling", async (Guid id, ClaimsPrincipal user, LabelingService labeling, CancellationToken ct) =>
            ToResponse(await labeling.ProgressAsync(user.ToCaller(), id, ct)))
            .RequireAnyRole(SiteRoles.Helper, SiteRoles.Annotator, SiteRoles.Admin);

        dataset.MapPost("/labeling/submit", async (Guid id, ClaimsPrincipal user, LabelingService labeling, CancellationToken ct) =>
        {
            await labeling.SubmitAsync(user.ToCaller(), id, ct);
            return Results.NoContent();
        }).RequireAnyRole(SiteRoles.Helper, SiteRoles.Annotator, SiteRoles.Admin);

        app.MapGet("/labeling", async (ClaimsPrincipal user, LabelingService labeling, CancellationToken ct) =>
            (await labeling.LabelingQueueAsync(user.ToCaller(), ct))
                .Select(d => new LabelingTaskResponse(d.Id, d.Name, d.UpdatedAt, d.ReviewNote))
                .ToList())
            .RequireAnyRole(SiteRoles.Annotator, SiteRoles.Admin)
            .WithTags("Labeling");

        dataset.MapPut("/images/{imageId:guid}/labels", async (Guid id, Guid imageId, SaveLabelsRequest request, ClaimsPrincipal user, LabelingService labeling, CancellationToken ct) =>
        {
            var credit = request.Credit is { } c ? PhotoCredit.Checked(c.Source, c.Author, c.Page, c.License, c.LicenseUrl) : null;
            await labeling.SaveLabelsAsync(user.ToCaller(), id, imageId, [.. (request.Boxes ?? []).Select(b => (b.ClassId, b.X, b.Y, b.Width, b.Height))], credit, ct);
            return Results.NoContent();
        }).RequireAnyRole(SiteRoles.Helper, SiteRoles.Admin);

        dataset.MapGet("/annotations", async (Guid id, ClaimsPrincipal user, LabelingService labeling, CancellationToken ct) =>
            (await labeling.AnnotatedImagesAsync(user.ToCaller(), id, ct))
                .Select(i => new AnnotatedImageResponse(
                    i.Image.Id,
                    i.Image.FileName,
                    i.DownloadUrl,
                    i.Image.Width,
                    i.Image.Height,
                    [.. i.Boxes.Select(b => new BoxResponse(b.ClassId, b.X, b.Y, b.Width, b.Height))],
                    i.Image.Credit is { } c ? new PhotoCreditResponse(c.Source, c.Author, c.Page, c.License, c.LicenseUrl) : null))
                .ToList())
            .RequireAnyRole(SiteRoles.Helper, SiteRoles.Admin);

        dataset.MapPost("/review/approve", async (Guid id, ClaimsPrincipal user, LabelingService labeling, CatalogService catalog, CancellationToken ct) =>
            await DatasetEndpoints.ToResponseAsync(await labeling.ApproveAsync(user.ToCaller(), id, ct), catalog, ct))
            .RequireAnyRole(SiteRoles.Admin);

        dataset.MapPost("/review/reject", async (Guid id, RejectRequest request, ClaimsPrincipal user, LabelingService labeling, CatalogService catalog, CancellationToken ct) =>
            await DatasetEndpoints.ToResponseAsync(await labeling.RejectAsync(user.ToCaller(), id, request.Note, ct), catalog, ct))
            .RequireAnyRole(SiteRoles.Admin);

        app.MapGet("/review", async (ClaimsPrincipal user, LabelingService labeling, CancellationToken ct) =>
            (await labeling.ReviewQueueAsync(user.ToCaller(), ct))
                .Select(d => new DatasetSummary(d.Id, d.Name, d.Status.ToString(), d.Classes.Count, d.UpdatedAt, d.ClassIds))
                .ToList())
            .RequireAnyRole(SiteRoles.Admin)
            .WithTags("Labeling");
    }

    private static LabelingResponse ToResponse(LabelingProgress progress) => new(progress.ProjectUrl, progress.Done, progress.Total);
}
