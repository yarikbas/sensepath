using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Common.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.IntegrationTests;

public sealed class ImagesApiTests(CatalogApiFactory factory)
{
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>The browser's side: send the file straight to storage with the upload link.</summary>
    private static async Task<HttpResponseMessage> PutFileAsync(Uri uploadUrl, byte[] bytes, string contentType)
    {
        using var browser = new HttpClient();
        using var content = new ByteArrayContent(bytes);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        return await browser.PutAsync(uploadUrl, content, Ct);
    }

    private async Task<(HttpClient User, DatasetResponse Dataset)> UserWithDatasetAsync()
    {
        var user = await factory.CreateUploaderAsync();
        var keys = await (await user.PostAsJsonAsync("/classes", new CreateClassRequest($"keys-{Guid.NewGuid():N}"[..20], "Ключі"), Ct)).Content.ReadFromJsonAsync<ClassResponse>(Ct);
        var created = await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Фото", null, [keys!.Id]), Ct);
        return (user, (await created.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!);
    }

    private static async Task<UploadResponse> StartAsync(HttpClient user, Guid datasetId, string contentType = "image/png")
    {
        var response = await user.PostAsJsonAsync($"/datasets/{datasetId}/images", new StartUploadRequest(contentType, "keys.png"), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<UploadResponse>(Ct))!;
    }

    [Fact]
    public async Task Photo_goes_from_upload_link_to_storage_and_into_the_dataset()
    {
        var (user, dataset) = await UserWithDatasetAsync();

        var upload = await StartAsync(user, dataset.Id);
        (await PutFileAsync(upload.UploadUrl, Png, "image/png")).StatusCode.ShouldBe(HttpStatusCode.OK);
        var completed = await user.PostAsync($"/datasets/{dataset.Id}/images/{upload.Id}/complete", null, Ct);

        completed.StatusCode.ShouldBe(HttpStatusCode.OK);
        var images = (await user.GetFromJsonAsync<ImageResponse[]>($"/datasets/{dataset.Id}/images", Ct))!;
        var image = images.ShouldHaveSingleItem();
        image.Id.ShouldBe(upload.Id);
        image.FileName.ShouldBe("keys.png");
        image.SizeBytes.ShouldBe(Png.Length);
        using var browser = new HttpClient();
        (await browser.GetByteArrayAsync(image.DownloadUrl, Ct)).ShouldBe(Png);
    }

    [Fact]
    public async Task Finished_upload_announces_ImageUploaded_through_the_outbox()
    {
        var (user, dataset) = await UserWithDatasetAsync();
        var upload = await StartAsync(user, dataset.Id);
        await PutFileAsync(upload.UploadUrl, Png, "image/png");

        await user.PostAsync($"/datasets/{dataset.Id}/images/{upload.Id}/complete", null, Ct);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var rows = await db.Set<OutboxMessage>().Where(m => m.Key == dataset.Id.ToString()).ToListAsync(Ct);
        var row = rows.ShouldHaveSingleItem();
        row.Topic.ShouldBe("catalog.image-events");
        var uploaded = EventEnvelope.Parser.ParseFrom(row.Payload).Payload.Unpack<ImageUploaded>();
        uploaded.ImageId.ShouldBe(upload.Id.ToString());
        uploaded.ObjectKey.ShouldBe($"datasets/{dataset.Id}/{upload.Id}");
        uploaded.SizeBytes.ShouldBe(Png.Length);
    }

    [Fact]
    public async Task Completing_before_the_file_is_uploaded_is_a_conflict()
    {
        var (user, dataset) = await UserWithDatasetAsync();
        var upload = await StartAsync(user, dataset.Id);

        var response = await user.PostAsync($"/datasets/{dataset.Id}/images/{upload.Id}/complete", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("UploadMissing");
        (await user.GetFromJsonAsync<ImageResponse[]>($"/datasets/{dataset.Id}/images", Ct))!.ShouldBeEmpty();
    }

    [Fact]
    public async Task Photos_are_accepted_only_after_consent()
    {
        var user = factory.CreateClientFor();
        var created = await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Фото", null, []), Ct);
        var dataset = (await created.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        (await user.GetFromJsonAsync<PhotoConsentResponse>("/photo-consent", Ct))!.GivenAt.ShouldBeNull();

        var refused = await user.PostAsJsonAsync($"/datasets/{dataset.Id}/images", new StartUploadRequest("image/png", "keys.png"), Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await refused.Content.ReadAsStringAsync(Ct)).ShouldContain("ConsentRequired");

        var before = DateTimeOffset.UtcNow.AddSeconds(-1);
        var given = await (await user.PostAsync("/photo-consent", null, Ct)).Content.ReadFromJsonAsync<PhotoConsentResponse>(Ct);

        given!.GivenAt!.Value.ShouldBeGreaterThan(before);
        await StartAsync(user, dataset.Id);
        (await factory.CreateClientFor().GetFromJsonAsync<PhotoConsentResponse>("/photo-consent", Ct))!.GivenAt.ShouldBeNull();
    }

    [Fact]
    public async Task Consent_given_twice_keeps_its_first_date()
    {
        var user = factory.CreateClientFor();

        var answers = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => user.PostAsync("/photo-consent", null, Ct)));

        answers.ShouldAllBe(a => a.StatusCode == HttpStatusCode.OK);
        var dates = await Task.WhenAll(answers.Select(a => a.Content.ReadFromJsonAsync<PhotoConsentResponse>(Ct)));
        dates.Select(d => d!.GivenAt).Distinct().Count().ShouldBe(1);
    }

    [Fact]
    public async Task A_finished_photo_cannot_be_replaced_with_its_old_upload_link()
    {
        var (user, dataset) = await UserWithDatasetAsync();
        var upload = await StartAsync(user, dataset.Id);
        await PutFileAsync(upload.UploadUrl, Png, "image/png");
        await user.PostAsync($"/datasets/{dataset.Id}/images/{upload.Id}/complete", null, Ct);
        await SetAsync<DatasetImage>(upload.Id, i => i.MarkProcessed(new ProcessedPhoto("clean", "image/png", 9, 64, 64, "thumb", 1, 0), DateTimeOffset.UtcNow));

        await PutFileAsync(upload.UploadUrl, [.. Png, 5, 6], "image/png");
        var again = await user.PostAsync($"/datasets/{dataset.Id}/images/{upload.Id}/complete", null, Ct);

        (await again.Content.ReadFromJsonAsync<ImageResponse>(Ct))!.Status.ShouldBe("Processed");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        (await db.Set<OutboxMessage>().CountAsync(m => m.Key == dataset.Id.ToString(), Ct)).ShouldBe(1);
    }

    [Fact]
    public async Task A_photo_finished_after_the_dataset_was_sent_is_refused_and_its_file_deleted()
    {
        var (user, dataset) = await UserWithDatasetAsync();
        var upload = await StartAsync(user, dataset.Id);
        await PutFileAsync(upload.UploadUrl, Png, "image/png");
        await SetAsync<Dataset>(dataset.Id, d => d.SendToCheck(publish: false, DateTimeOffset.UtcNow));

        var response = await user.PostAsync($"/datasets/{dataset.Id}/images/{upload.Id}/complete", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("DatasetLocked");
        var blobs = factory.Services.GetRequiredService<IBlobStorage>();
        (await blobs.GetInfoAsync($"datasets/{dataset.Id}/{upload.Id}", Ct)).ShouldBeNull();
    }

    [Fact]
    public async Task A_photo_and_sending_the_dataset_at_the_same_moment_do_not_both_pass()
    {
        var (_, dataset) = await UserWithDatasetAsync();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var read = await db.Datasets.SingleAsync(d => d.Id == dataset.Id, Ct);
        await SetAsync<Dataset>(dataset.Id, d => d.SendToCheck(publish: false, DateTimeOffset.UtcNow));

        read.AddPhoto(DateTimeOffset.UtcNow);

        await Should.ThrowAsync<DbUpdateConcurrencyException>(() => db.SaveChangesAsync(Ct));
    }

    private async Task SetAsync<T>(Guid id, Action<T> change)
        where T : class
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        change((await db.FindAsync<T>([id], Ct))!);
        await db.SaveChangesAsync(Ct);
    }

    [Fact]
    public async Task Upload_link_only_accepts_the_announced_content_type()
    {
        var (user, dataset) = await UserWithDatasetAsync();
        var upload = await StartAsync(user, dataset.Id, "image/png");

        var response = await PutFileAsync(upload.UploadUrl, "<svg/>"u8.ToArray(), "image/svg+xml");

        response.IsSuccessStatusCode.ShouldBeFalse();
    }

    [Fact]
    public async Task Unsupported_format_is_refused()
    {
        var (user, dataset) = await UserWithDatasetAsync();

        var response = await user.PostAsJsonAsync($"/datasets/{dataset.Id}/images", new StartUploadRequest("image/svg+xml", "x.svg"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("UnsupportedImageType");
    }

    [Fact]
    public async Task Another_user_cannot_add_or_see_photos()
    {
        var (_, dataset) = await UserWithDatasetAsync();
        var stranger = factory.CreateClientFor();

        (await stranger.PostAsJsonAsync($"/datasets/{dataset.Id}/images", new StartUploadRequest("image/png", null), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await stranger.GetAsync($"/datasets/{dataset.Id}/images", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Deleted_photo_is_removed_from_storage()
    {
        var (user, dataset) = await UserWithDatasetAsync();
        var upload = await StartAsync(user, dataset.Id);
        await PutFileAsync(upload.UploadUrl, Png, "image/png");
        await user.PostAsync($"/datasets/{dataset.Id}/images/{upload.Id}/complete", null, Ct);
        var downloadUrl = (await user.GetFromJsonAsync<ImageResponse[]>($"/datasets/{dataset.Id}/images", Ct))![0].DownloadUrl;

        (await user.DeleteAsync($"/datasets/{dataset.Id}/images/{upload.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await user.GetFromJsonAsync<ImageResponse[]>($"/datasets/{dataset.Id}/images", Ct))!.ShouldBeEmpty();
        await factory.CleanLeftoversAsync();
        using var browser = new HttpClient();
        (await browser.GetAsync(downloadUrl, Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}
