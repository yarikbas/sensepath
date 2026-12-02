using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Api.Endpoints;

public sealed record StartUploadRequest(string ContentType, string? FileName);

/// <summary>Upload with <c>PUT {UploadUrl}</c>, header <c>Content-Type: {ContentType}</c>, body = the file; then call <c>complete</c>.</summary>
public sealed record UploadResponse(Guid Id, Uri UploadUrl, string ContentType, DateTimeOffset ExpiresAt, long MaxSizeBytes);

public sealed record ImageResponse(Guid Id, string? FileName, string ContentType, long? SizeBytes, string Status, Uri? DownloadUrl, DateTimeOffset CreatedAt);

internal static class ImageEndpoints
{
    public static void MapImageEndpoints(this IEndpointRouteBuilder app)
    {
        var images = app.MapGroup("/datasets/{datasetId:guid}/images").RequireAuthorization().WithTags("Images");

        images.MapGet("/", async (Guid datasetId, ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
            (await service.ListAsync(user.ToCaller(), datasetId, ct)).Select(i => ToResponse(i.Image, i.DownloadUrl)));

        images.MapPost("/", async (Guid datasetId, StartUploadRequest request, ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
        {
            var started = await service.StartUploadAsync(user.ToCaller(), datasetId, request.ContentType, request.FileName, ct);
            return Results.Created(
                $"/datasets/{datasetId}/images/{started.Image.Id}",
                new UploadResponse(started.Image.Id, started.UploadUrl, started.Image.ContentType, started.ExpiresAt, DatasetImage.MaxSizeBytes));
        });

        images.MapPost("/{imageId:guid}/complete", async (Guid datasetId, Guid imageId, ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
            ToResponse(await service.CompleteUploadAsync(user.ToCaller(), datasetId, imageId, ct), null));

        images.MapDelete("/{imageId:guid}", async (Guid datasetId, Guid imageId, ClaimsPrincipal user, ImageService service, CancellationToken ct) =>
        {
            await service.DeleteAsync(user.ToCaller(), datasetId, imageId, ct);
            return Results.NoContent();
        });
    }

    private static ImageResponse ToResponse(DatasetImage i, Uri? downloadUrl) =>
        new(i.Id, i.FileName, i.ContentType, i.SizeBytes, i.Status.ToString(), downloadUrl, i.CreatedAt);
}
