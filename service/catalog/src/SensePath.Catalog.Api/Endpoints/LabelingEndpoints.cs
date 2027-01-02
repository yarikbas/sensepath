using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

/// <param name="Publish">The owner agrees that everybody will see the checked photos in the catalogue.</param>
public sealed record SendDatasetRequest(bool Publish = false);

/// <summary>What waits for the annotator and what they have done. <paramref name="OwnWaiting"/>: their own photos, which others check.</summary>
public sealed record CheckSummaryResponse(int Waiting, int OwnWaiting, int Accepted, int Refused);

/// <summary>A photo to decide about. Every one of <paramref name="Classes"/> that is on it gets a box.</summary>
/// <param name="ClassId">What the owner says is on the photo.</param>
/// <param name="Others">Things of the catalogue that the annotator has marked besides them.</param>
/// <param name="Check"><c>Waiting</c>, or <c>Accepted</c>/<c>Refused</c> when the annotator decides again.</param>
public sealed record CheckPhotoResponse(
    Guid Id, Uri? DownloadUrl, int? Width, int? Height, Guid? ClassId, IReadOnlyList<ClassResponse> Classes, IReadOnlyList<BoxResponse> Boxes, string Check, string? Refusal, string? RefusalNote,
    IReadOnlyList<ClassResponse> Others);

public sealed record PastDecisionResponse(
    Guid Id, Uri? ThumbnailUrl, IReadOnlyList<string> Classes, string Check, string? Refusal, string? RefusalNote, DateTimeOffset CheckedAt, bool CanChange);

public sealed record PastDecisionPage(IReadOnlyList<PastDecisionResponse> Items, int Total, int Page, int PageSize);

/// <summary>
/// Boxes accept the photo; a <paramref name="Refusal"/> (<c>NotThere</c>, <c>Unclear</c>, <c>TooSmall</c>,
/// <c>Unsuitable</c>, <c>Other</c> with a <paramref name="Note"/>) turns it down.
/// </summary>
public sealed record DecidePhotoRequest(IReadOnlyList<BoxResponse>? Boxes = null, string? Refusal = null, string? Note = null);

public sealed record BoxResponse(Guid ClassId, double X, double Y, double Width, double Height);

/// <summary>Whom the licence of a ready-made photo tells to name.</summary>
public sealed record PhotoCreditResponse(string Source, string? Author, Uri Page, string License, Uri LicenseUrl);

public sealed record AnnotatedImageResponse(
    Guid Id, string? FileName, Uri? DownloadUrl, int? Width, int? Height, IReadOnlyList<BoxResponse> Boxes, PhotoCreditResponse? Credit = null);

/// <summary>What another tool knows about a photo; replaces the boxes it had.</summary>
public sealed record SaveLabelsRequest(IReadOnlyList<BoxResponse> Boxes, PhotoCreditResponse? Credit = null);

/// <summary>The owner sends a dataset (<see cref="CheckingService"/>), annotators check its photos (<see cref="AnnotatorService"/>).</summary>
internal static class LabelingEndpoints
{
    public static void MapLabelingEndpoints(this IEndpointRouteBuilder app)
    {
        var dataset = app.MapGroup("/datasets/{id:guid}").WithTags("Labeling");

        dataset.MapPost("/send", async (Guid id, SendDatasetRequest? request, ClaimsPrincipal user, CheckingService checking, CatalogService catalog, CancellationToken ct) =>
            await DatasetEndpoints.ToResponseAsync(await checking.SendAsync(user.ToCaller(), id, request?.Publish ?? false, ct), catalog, ct))
            .RequireAnyRole(SiteRoles.Helper);

        dataset.MapPost("/reopen", async (Guid id, ClaimsPrincipal user, CheckingService checking, CatalogService catalog, CancellationToken ct) =>
            await DatasetEndpoints.ToResponseAsync(await checking.ReopenAsync(user.ToCaller(), id, ct), catalog, ct))
            .RequireAnyRole(SiteRoles.Helper);

        dataset.MapPut("/images/{imageId:guid}/labels", async (Guid id, Guid imageId, SaveLabelsRequest request, ClaimsPrincipal user, CheckingService checking, CancellationToken ct) =>
        {
            var credit = request.Credit is { } c ? PhotoCredit.Checked(c.Source, c.Author, c.Page, c.License, c.LicenseUrl) : null;
            await checking.SaveLabelsAsync(user.ToCaller(), id, imageId, ToBoxes(request.Boxes), credit, ct);
            return Results.NoContent();
        }).RequireAnyRole(SiteRoles.Helper, SiteRoles.Admin);

        dataset.MapGet("/annotations", async (Guid id, ClaimsPrincipal user, CheckingService checking, CancellationToken ct) =>
            (await checking.AnnotatedImagesAsync(user.ToCaller(), id, ct))
                .Select(i => new AnnotatedImageResponse(
                    i.Image.Id,
                    i.Image.FileName,
                    i.DownloadUrl,
                    i.Image.Width,
                    i.Image.Height,
                    ToResponse(i.Boxes),
                    i.Image.Credit is { } c ? new PhotoCreditResponse(c.Source, c.Author, c.Page, c.License, c.LicenseUrl) : null))
                .ToList())
            .RequireAnyRole(SiteRoles.Helper, SiteRoles.Admin);

        var tasks = app.MapGroup("/labeling").RequireAnyRole(SiteRoles.Annotator).WithTags("Labeling");

        tasks.MapGet("/", async (ClaimsPrincipal user, AnnotatorService annotator, CancellationToken ct) =>
        {
            var summary = await annotator.SummaryAsync(user.ToCaller(), ct);
            return new CheckSummaryResponse(summary.Waiting, summary.OwnWaiting, summary.Accepted, summary.Refused);
        });

        tasks.MapGet("/classes", async (ClaimsPrincipal user, AnnotatorService annotator, CancellationToken ct) =>
            (await annotator.CatalogueAsync(user.ToCaller(), ct)).Select(ClassEndpoints.ToResponse));

        tasks.MapPost("/next", async (Guid? insteadOf, ClaimsPrincipal user, AnnotatorService annotator, CancellationToken ct) =>
            await annotator.NextAsync(user.ToCaller(), insteadOf, ct) is { } photo ? Results.Ok(ToResponse(photo)) : Results.NoContent())
            .Produces<CheckPhotoResponse>();

        tasks.MapGet("/history", async (int? page, ClaimsPrincipal user, AnnotatorService annotator, CancellationToken ct) =>
        {
            var number = Math.Max(1, page ?? 1);
            var found = await annotator.HistoryAsync(user.ToCaller(), number, ct);
            return new PastDecisionPage(
                [.. found.Items.Select(d => new PastDecisionResponse(
                    d.Image.Id, d.ThumbnailUrl, d.Classes, d.Image.Check.ToString(), d.Image.Refusal?.ToString(), d.Image.RefusalNote, d.Image.CheckedAt!.Value, d.CanChange))],
                found.Total,
                number,
                AnnotatorService.HistoryPageSize);
        });

        tasks.MapGet("/photos/{id:guid}", async (Guid id, ClaimsPrincipal user, AnnotatorService annotator, CancellationToken ct) =>
            ToResponse(await annotator.PhotoAsync(user.ToCaller(), id, ct)));

        tasks.MapPut("/photos/{id:guid}", async (Guid id, DecidePhotoRequest request, ClaimsPrincipal user, AnnotatorService annotator, CancellationToken ct) =>
        {
            if (request.Refusal is null)
            {
                await annotator.AcceptAsync(user.ToCaller(), id, ToBoxes(request.Boxes), ct);
            }
            else
            {
                await annotator.RefuseAsync(user.ToCaller(), id, ParseRefusal(request.Refusal), request.Note, ct);
            }

            return Results.NoContent();
        });

        tasks.MapPut("/photos/{id:guid}/classes/{classId:guid}", async (Guid id, Guid classId, CreateClassRequest request, ClaimsPrincipal user, AnnotatorService annotator, CancellationToken ct) =>
            ClassEndpoints.ToResponse(await annotator.CorrectClassAsync(user.ToCaller(), id, classId, request.Key, request.Name, ct)));
    }

    private static CheckPhotoResponse ToResponse(PhotoToCheck p) => new(
        p.Image.Id,
        p.DownloadUrl,
        p.Image.Width,
        p.Image.Height,
        p.Image.ClassId,
        [.. p.Classes.Select(ClassEndpoints.ToResponse)],
        ToResponse(p.Boxes),
        p.Image.Check.ToString(),
        p.Image.Refusal?.ToString(),
        p.Image.RefusalNote,
        [.. p.Others.Select(ClassEndpoints.ToResponse)]);

    private static IReadOnlyList<NewBox> ToBoxes(IReadOnlyList<BoxResponse>? boxes) => [.. (boxes ?? []).Select(b => new NewBox(b.ClassId, b.X, b.Y, b.Width, b.Height))];

    private static IReadOnlyList<BoxResponse> ToResponse(IReadOnlyList<Annotation> boxes) => [.. boxes.Select(b => new BoxResponse(b.ClassId, b.X, b.Y, b.Width, b.Height))];

    private static PhotoRefusal ParseRefusal(string text) =>
        Enum.GetNames<PhotoRefusal>().Contains(text, StringComparer.Ordinal)
            ? Enum.Parse<PhotoRefusal>(text)
            : throw new DomainException("InvalidRefusal", $"Reason must be one of: {string.Join(", ", Enum.GetNames<PhotoRefusal>())}.");
}
