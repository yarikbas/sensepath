using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

public sealed record StartUploadRequest(string ContentType, string? FileName = null, Guid? ClassId = null);

/// <summary>Upload with <c>PUT {UploadUrl}</c>, header <c>Content-Type: {ContentType}</c>, body = the file; then call <c>complete</c>.</summary>
public sealed record UploadResponse(Guid Id, Uri UploadUrl, string ContentType, DateTimeOffset ExpiresAt, long MaxSizeBytes);

/// <summary>
/// <c>Status</c>: <c>Uploaded</c> (media is cleaning it, no links yet), <c>Processed</c> (links to the clean copy and its
/// preview), <c>Rejected</c> (see <c>Rejection</c>). <c>DuplicateOf</c>: an earlier photo of the dataset that looks the same.
/// <c>Check</c>: <c>Waiting</c>, <c>Accepted</c> or <c>Refused</c> by an annotator, then <c>Refusal</c> says why.
/// </summary>
public sealed record ImageResponse(
    Guid Id,
    string? FileName,
    string ContentType,
    long? SizeBytes,
    string Status,
    Uri? DownloadUrl,
    Uri? ThumbnailUrl,
    int? Width,
    int? Height,
    int? FacesBlurred,
    Guid? DuplicateOf,
    string? Rejection,
    DateTimeOffset CreatedAt,
    Guid? ClassId,
    string Check,
    string? Refusal,
    string? RefusalNote,
    bool FromCatalogue);

/// <summary><c>GivenAt</c>: when the caller agreed to the processing of their photos; uploads are refused until then.</summary>
public sealed record PhotoConsentResponse(DateTimeOffset? GivenAt);

internal static class ImageEndpoints
{
    public static void MapImageEndpoints(this IEndpointRouteBuilder app)
    {
        var consent = app.MapGroup("/photo-consent").RequireAnyRole(SiteRoles.User, SiteRoles.Helper).WithTags("Images");
        consent.MapGet("/", async (ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
            new PhotoConsentResponse(await service.ConsentAsync(user.ToCaller(), ct)));
        consent.MapPost("/", async (ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
            new PhotoConsentResponse(await service.GiveConsentAsync(user.ToCaller(), ct)));

        var images = app.MapGroup("/datasets/{datasetId:guid}/images").RequireAnyRole(SiteRoles.User, SiteRoles.Helper, SiteRoles.Admin).WithTags("Images");

        images.MapGet("/", async (Guid datasetId, ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
            (await service.ListAsync(user.ToCaller(), datasetId, ct)).Select(i => ToResponse(i.Image, i.DownloadUrl, i.ThumbnailUrl)));

        images.MapPost("/", async (Guid datasetId, StartUploadRequest request, ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
        {
            var started = await service.StartUploadAsync(user.ToCaller(), datasetId, request.ContentType, request.FileName, request.ClassId, ct);
            return Results.Created(
                $"/datasets/{datasetId}/images/{started.Image.Id}",
                new UploadResponse(started.Image.Id, started.UploadUrl, started.Image.ContentType, started.ExpiresAt, DatasetImage.MaxSizeBytes));
        });

        images.MapPost("/{imageId:guid}/complete", async (Guid datasetId, Guid imageId, ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
            ToResponse(await service.CompleteUploadAsync(user.ToCaller(), datasetId, imageId, ct), null, null));

        images.MapDelete("/{imageId:guid}", async (Guid datasetId, Guid imageId, ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
        {
            await service.DeleteAsync(user.ToCaller(), datasetId, imageId, ct);
            return Results.NoContent();
        });
    }

    private static ImageResponse ToResponse(DatasetImage i, Uri? downloadUrl, Uri? thumbnailUrl) =>
        new(i.Id, i.FileName, i.ContentType, i.SizeBytes, i.Status.ToString(), downloadUrl, thumbnailUrl, i.Width, i.Height, i.FacesBlurred, i.DuplicateOfId, i.Rejection?.ToString(), i.CreatedAt, i.ClassId, i.Check.ToString(), i.Refusal?.ToString(), i.RefusalNote, i.SharesFiles);
}
