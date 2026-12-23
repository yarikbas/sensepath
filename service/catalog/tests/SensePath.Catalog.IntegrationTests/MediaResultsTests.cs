using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Application;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Media.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.IntegrationTests;

/// <summary>catalog's side of media's results (media.image-events), fed through the real inbox.</summary>
public sealed class MediaResultsTests(CatalogApiFactory factory)
{
    private static readonly byte[] Upload = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];
    private static readonly byte[] Clean = [0xFF, 0xD8, 0xFF, 9, 9, 9];
    private static readonly byte[] Thumb = [0xFF, 0xD8, 0xFF, 7];

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task PutAsync(Uri url, byte[] bytes, string contentType)
    {
        using var browser = new HttpClient();
        using var content = new ByteArrayContent(bytes);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        (await browser.PutAsync(url, content, Ct)).EnsureSuccessStatusCode();
    }

    /// <summary>A user's dataset with one uploaded (not yet processed) photo.</summary>
    private async Task<(HttpClient User, Guid DatasetId, Guid ImageId)> UploadedPhotoAsync(HttpClient? user = null, Guid? datasetId = null)
    {
        user ??= await factory.CreateUploaderAsync();
        if (datasetId is null)
        {
            var created = await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Ключі", null, []), Ct);
            datasetId = (await created.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Id;
        }

        var start = await user.PostAsJsonAsync($"/datasets/{datasetId}/images", new StartUploadRequest("image/png", "keys.png"), Ct);
        var upload = (await start.Content.ReadFromJsonAsync<UploadResponse>(Ct))!;
        await PutAsync(upload.UploadUrl, Upload, "image/png");
        (await user.PostAsync($"/datasets/{datasetId}/images/{upload.Id}/complete", null, Ct)).EnsureSuccessStatusCode();
        return (user, datasetId.Value, upload.Id);
    }

    /// <summary>What media does: store the clean copy and preview, then announce the result.</summary>
    private async Task<InboxResult> MediaProcessedAsync(Guid datasetId, Guid imageId, ulong hash = 0xABCD, string eventId = "")
    {
        var key = $"datasets/{datasetId}/{imageId}";
        var blobs = factory.Services.GetRequiredService<IBlobStorage>();
        await PutAsync(blobs.CreateUploadUrl($"{key}.clean", "image/jpeg", TimeSpan.FromMinutes(1)), Clean, "image/jpeg");
        await PutAsync(blobs.CreateUploadUrl($"{key}.thumb", "image/jpeg", TimeSpan.FromMinutes(1)), Thumb, "image/jpeg");
        return await DeliverAsync(eventId, datasetId, new ImageProcessed
        {
            ImageId = imageId.ToString(),
            DatasetId = datasetId.ToString(),
            OwnerId = Guid.Empty.ToString(),
            ObjectKey = $"{key}.clean",
            ContentType = "image/jpeg",
            SizeBytes = Clean.Length,
            Width = 640,
            Height = 480,
            ThumbnailKey = $"{key}.thumb",
            PerceptualHash = hash,
            FacesBlurred = 2,
            ProcessedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
        });
    }

    private Task<InboxResult> DeliverAsync(string eventId, Guid datasetId, IMessage payload) =>
        factory.DeliverAsync(payload, datasetId.ToString(), eventId);

    private static async Task<ImageResponse> PhotoAsync(HttpClient user, Guid datasetId, Guid imageId) =>
        (await user.GetFromJsonAsync<ImageResponse[]>($"/datasets/{datasetId}/images", Ct))!.Single(i => i.Id == imageId);

    [Fact]
    public async Task Photo_waits_for_media_and_shows_no_picture_meanwhile()
    {
        var (user, datasetId, imageId) = await UploadedPhotoAsync();

        var photo = await PhotoAsync(user, datasetId, imageId);

        photo.Status.ShouldBe("Uploaded");
        photo.ThumbnailUrl.ShouldBeNull();
    }

    [Fact]
    public async Task Processed_photo_links_the_clean_copy_and_its_preview()
    {
        var (user, datasetId, imageId) = await UploadedPhotoAsync();

        (await MediaProcessedAsync(datasetId, imageId)).ShouldBe(InboxResult.Handled);

        var photo = await PhotoAsync(user, datasetId, imageId);
        photo.Status.ShouldBe("Processed");
        photo.ContentType.ShouldBe("image/jpeg");
        photo.SizeBytes.ShouldBe(Clean.Length);
        (photo.Width, photo.Height).ShouldBe((640, 480));
        photo.FacesBlurred.ShouldBe(2);
        using var browser = new HttpClient();
        (await browser.GetByteArrayAsync(photo.DownloadUrl, Ct)).ShouldBe(Clean);
        (await browser.GetByteArrayAsync(photo.ThumbnailUrl, Ct)).ShouldBe(Thumb);
    }

    [Fact]
    public async Task The_same_result_delivered_twice_is_applied_once()
    {
        var (_, datasetId, imageId) = await UploadedPhotoAsync();

        (await MediaProcessedAsync(datasetId, imageId, eventId: "media-1")).ShouldBe(InboxResult.Handled);
        (await MediaProcessedAsync(datasetId, imageId, eventId: "media-1")).ShouldBe(InboxResult.Duplicate);
    }

    [Fact]
    public async Task A_photo_that_looks_like_an_earlier_one_is_marked_as_its_copy()
    {
        var (user, datasetId, first) = await UploadedPhotoAsync();
        var (_, _, second) = await UploadedPhotoAsync(user, datasetId);
        var (_, _, other) = await UploadedPhotoAsync(user, datasetId);

        await MediaProcessedAsync(datasetId, first, hash: 0b1111_0000);
        await MediaProcessedAsync(datasetId, second, hash: 0b1111_0001);
        await MediaProcessedAsync(datasetId, other, hash: ~0UL);

        (await PhotoAsync(user, datasetId, first)).DuplicateOf.ShouldBeNull();
        (await PhotoAsync(user, datasetId, second)).DuplicateOf.ShouldBe(first);
        (await PhotoAsync(user, datasetId, other)).DuplicateOf.ShouldBeNull();
    }

    [Fact]
    public async Task When_the_original_is_deleted_its_copies_point_at_a_photo_that_is_still_there()
    {
        var (user, datasetId, first) = await UploadedPhotoAsync();
        var (_, _, second) = await UploadedPhotoAsync(user, datasetId);
        var (_, _, third) = await UploadedPhotoAsync(user, datasetId);
        await MediaProcessedAsync(datasetId, first);
        await MediaProcessedAsync(datasetId, second);
        await MediaProcessedAsync(datasetId, third);

        (await user.DeleteAsync($"/datasets/{datasetId}/images/{first}", Ct)).EnsureSuccessStatusCode();

        (await PhotoAsync(user, datasetId, second)).DuplicateOf.ShouldBeNull();
        (await PhotoAsync(user, datasetId, third)).DuplicateOf.ShouldBe(second);
    }

    [Fact]
    public async Task Rejected_photo_stays_listed_with_the_reason_and_no_link()
    {
        var (user, datasetId, imageId) = await UploadedPhotoAsync();

        await DeliverAsync("", datasetId, new ImageRejected
        {
            ImageId = imageId.ToString(),
            DatasetId = datasetId.ToString(),
            ObjectKey = $"datasets/{datasetId}/{imageId}",
            Reason = RejectionReason.TooSmall,
        });

        var photo = await PhotoAsync(user, datasetId, imageId);
        photo.Status.ShouldBe("Rejected");
        photo.Rejection.ShouldBe("TooSmall");
        photo.DownloadUrl.ShouldBeNull();
    }

    [Fact]
    public async Task Deleting_a_processed_photo_removes_every_file()
    {
        var (user, datasetId, imageId) = await UploadedPhotoAsync();
        await MediaProcessedAsync(datasetId, imageId);

        (await user.DeleteAsync($"/datasets/{datasetId}/images/{imageId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await factory.CleanLeftoversAsync();

        var blobs = factory.Services.GetRequiredService<IBlobStorage>();
        foreach (var suffix in new[] { "", ".clean", ".thumb" })
        {
            (await blobs.GetInfoAsync($"datasets/{datasetId}/{imageId}{suffix}", Ct)).ShouldBeNull();
        }
    }

    [Fact]
    public async Task A_result_for_a_photo_deleted_meanwhile_cleans_up_its_files()
    {
        var (user, datasetId, imageId) = await UploadedPhotoAsync();
        (await user.DeleteAsync($"/datasets/{datasetId}/images/{imageId}", Ct)).EnsureSuccessStatusCode();

        // media was already working on it and stores the clean copy afterwards.
        (await MediaProcessedAsync(datasetId, imageId)).ShouldBe(InboxResult.Handled);
        await factory.CleanLeftoversAsync();

        var blobs = factory.Services.GetRequiredService<IBlobStorage>();
        (await blobs.GetInfoAsync($"datasets/{datasetId}/{imageId}.clean", Ct)).ShouldBeNull();
        (await blobs.GetInfoAsync($"datasets/{datasetId}/{imageId}.thumb", Ct)).ShouldBeNull();
    }
}
