using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.IntegrationTests;

/// <summary>A service of its own: these tests move the clock for everything that waits to be deleted.</summary>
public sealed class HousekeepingFixture : IAsyncLifetime
{
    public CatalogApiFactory Api { get; } = new();

    public ValueTask InitializeAsync() => Api.InitializeAsync();

    public ValueTask DisposeAsync() => Api.DisposeAsync();
}

/// <summary>What happens to files nobody needs any more, also when storage is down or a file comes back.</summary>
public sealed class HousekeepingTests(HousekeepingFixture fixture) : IClassFixture<HousekeepingFixture>
{
    private static readonly byte[] File = [0x89, 0x50, 0x4E, 0x47, 1, 2, 3, 4];

    private readonly CatalogApiFactory _api = fixture.Api;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private IBlobStorage Blobs => _api.Services.GetRequiredService<IBlobStorage>();

    private static async Task PutAsync(Uri url)
    {
        using var browser = new HttpClient();
        using var content = new ByteArrayContent(File);
        content.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        (await browser.PutAsync(url, content, Ct)).EnsureSuccessStatusCode();
    }

    private Task StoreAsync(string key) => Blobs.PutAsync(key, File, "image/png", Ct);

    private async Task<bool> ExistsAsync(string key) => await Blobs.GetInfoAsync(key, Ct) is not null;

    private async Task<(HttpClient User, Guid Dataset, UploadResponse Upload, string Key)> StartedUploadAsync(Guid? userId = null)
    {
        var user = await _api.CreateUploaderAsync(userId);
        var created = await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Ключі", null, []), Ct);
        var dataset = (await created.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Id;
        var start = await user.PostAsJsonAsync($"/datasets/{dataset}/images", new StartUploadRequest("image/png", "keys.png"), Ct);
        var upload = (await start.Content.ReadFromJsonAsync<UploadResponse>(Ct))!;
        await PutAsync(upload.UploadUrl);
        return (user, dataset, upload, $"datasets/{dataset}/{upload.Id}");
    }

    private async Task<(HttpClient User, Guid Dataset, UploadResponse Upload, string Key)> UploadedAsync(Guid? userId = null)
    {
        var photo = await StartedUploadAsync(userId);
        (await photo.User.PostAsync($"/datasets/{photo.Dataset}/images/{photo.Upload.Id}/complete", null, Ct)).EnsureSuccessStatusCode();
        return photo;
    }

    /// <summary>media stores the clean copy and the preview, deletes the upload and tells catalog.</summary>
    private async Task CleanedByMediaAsync(Guid dataset, Guid image, string key)
    {
        await StoreAsync($"{key}.clean");
        await StoreAsync($"{key}.thumb");
        await Blobs.DeleteAsync(key, Ct);
        await using var scope = _api.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<ImageService>().ApplyProcessedAsync(
            dataset, image, new ProcessedPhoto($"{key}.clean", "image/png", 8, 64, 64, $"{key}.thumb", 1, 0), Ct);
        await scope.ServiceProvider.GetRequiredService<CatalogDb>().SaveChangesAsync(Ct); // the inbox does it
    }

    private async Task CleanLeftoversAsync(TimeSpan later = default, IBlobStorage? blobs = null)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        await new Leftovers(scope.ServiceProvider.GetRequiredService<ICatalogStore>(), blobs ?? Blobs, new LaterClock(later)).CleanAsync(Ct);
    }

    private async Task CleanStaleUploadsAsync(TimeSpan later)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        await new StaleUploads(scope.ServiceProvider.GetRequiredService<ICatalogStore>(), new LaterClock(later)).CleanAsync(Ct);
    }

    private async Task<int> LeftoversOfAsync(Guid dataset)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<CatalogDb>().Leftovers.CountAsync(l => l.Key.Contains(dataset.ToString()), Ct);
    }

    [Fact]
    public async Task Everything_of_a_deleted_dataset_goes_also_when_storage_was_down_at_first()
    {
        var (user, dataset, upload, key) = await UploadedAsync();
        await CleanedByMediaAsync(dataset, upload.Id, key);
        string[] manifests = [$"exports/{dataset}/manifest.json", $"exports/{dataset}/{Guid.NewGuid()}/manifest.json", $"exports/{dataset}/{Guid.NewGuid()}/manifest.json"];
        var strangers = $"exports/{Guid.NewGuid()}/manifest.json";
        foreach (var manifest in manifests.Append(strangers))
        {
            await StoreAsync(manifest);
        }

        (await user.DeleteAsync($"/datasets/{dataset}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await Should.ThrowAsync<AggregateException>(() => CleanLeftoversAsync(blobs: new StorageThatIsDown()));
        (await ExistsAsync($"{key}.clean")).ShouldBeTrue();

        await CleanLeftoversAsync(later: TimeSpan.FromMinutes(11));

        foreach (var file in manifests.Append($"{key}.clean").Append($"{key}.thumb"))
        {
            (await ExistsAsync(file)).ShouldBeFalse(file);
        }

        (await ExistsAsync(strangers)).ShouldBeTrue();

        await CleanLeftoversAsync(later: TimeSpan.FromMinutes(61));
        (await LeftoversOfAsync(dataset)).ShouldBe(0);
    }

    [Fact]
    public async Task Deleted_account_takes_its_photos_datasets_classes_and_consent_along()
    {
        var userId = Guid.NewGuid();
        var (user, dataset, upload, key) = await UploadedAsync(userId);
        await CleanedByMediaAsync(dataset, upload.Id, key);
        var (stranger, strangersDataset, _, _) = await UploadedAsync();
        foreach (var person in new[] { user, stranger })
        {
            var created = await person.PostAsJsonAsync("/classes", new CreateClassRequest("my-keys", "Мої ключі"), Ct);
            var own = (await created.Content.ReadFromJsonAsync<ClassResponse>(Ct))!.Id;
            (await person.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Річ", null, [own], "personal"), Ct)).EnsureSuccessStatusCode();
        }

        await using (var before = _api.Services.CreateAsyncScope())
        {
            var its = before.ServiceProvider.GetRequiredService<CatalogDb>();
            its.Add(new RewardedPhoto(userId, 1));
            await its.SaveChangesAsync(Ct);
        }

        await _api.DeliverAsync(new UserDeleted { UserId = userId.ToString(), DeletedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, userId.ToString());
        await CleanLeftoversAsync();

        (await user.GetAsync("/datasets", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized, "a token outlives the account by minutes");
        (await ExistsAsync($"{key}.clean")).ShouldBeFalse();
        await using var scope = _api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        (await db.Classes.CountAsync(c => c.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.Datasets.CountAsync(d => d.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.PhotoConsents.CountAsync(c => c.UserId == userId, Ct)).ShouldBe(0);
        (await db.RewardedPhotos.CountAsync(p => p.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.Set<OutboxMessage>().Where(m => m.Topic == "catalog.dataset-events" && m.Key == dataset.ToString()).ToListAsync(Ct))
            .ShouldContain(m => EventEnvelope.Parser.ParseFrom(m.Payload).Payload.Is(DatasetDeleted.Descriptor));

        (await stranger.GetFromJsonAsync<DatasetPage>("/datasets", Ct))!.Total.ShouldBe(2);
        (await stranger.GetAsync($"/datasets/{strangersDataset}", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await stranger.GetFromJsonAsync<List<ClassResponse>>("/classes", Ct))!.ShouldContain(c => c.Key == "my-keys");
    }

    [Fact]
    public async Task Photo_stored_again_with_its_old_link_after_the_deletion_goes_too()
    {
        var (user, dataset, upload, key) = await UploadedAsync();
        (await user.DeleteAsync($"/datasets/{dataset}/images/{upload.Id}", Ct)).EnsureSuccessStatusCode();
        await CleanLeftoversAsync();
        (await ExistsAsync(key)).ShouldBeFalse();

        await PutAsync(upload.UploadUrl);
        await CleanLeftoversAsync(later: TimeSpan.FromMinutes(61));

        (await ExistsAsync(key)).ShouldBeFalse();
        (await LeftoversOfAsync(dataset)).ShouldBe(0);
    }

    [Fact]
    public async Task Original_sent_again_after_the_faces_were_blurred_does_not_stay()
    {
        var (_, dataset, upload, key) = await UploadedAsync();
        await CleanedByMediaAsync(dataset, upload.Id, key);

        await PutAsync(upload.UploadUrl);
        await CleanLeftoversAsync(later: TimeSpan.FromMinutes(61));

        (await ExistsAsync(key)).ShouldBeFalse();
        (await ExistsAsync($"{key}.clean")).ShouldBeTrue();
    }

    [Fact]
    public async Task Upload_nobody_finished_is_deleted_after_a_day()
    {
        var (user, dataset, upload, key) = await StartedUploadAsync();

        await CleanStaleUploadsAsync(later: TimeSpan.FromHours(23));
        (await user.PostAsync($"/datasets/{dataset}/images/{upload.Id}/complete", null, Ct)).EnsureSuccessStatusCode();

        var (other, otherDataset, otherUpload, otherKey) = await StartedUploadAsync();
        await CleanStaleUploadsAsync(later: TimeSpan.FromHours(25));
        await CleanLeftoversAsync(later: TimeSpan.FromHours(25));

        (await ExistsAsync(otherKey)).ShouldBeFalse();
        (await other.PostAsync($"/datasets/{otherDataset}/images/{otherUpload.Id}/complete", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        key.ShouldNotBe(otherKey);
    }

    [Fact]
    public async Task Photo_media_never_answered_about_is_given_up_after_a_day()
    {
        var (user, dataset, upload, key) = await UploadedAsync();

        await CleanStaleUploadsAsync(later: TimeSpan.FromHours(25));

        var photo = (await user.GetFromJsonAsync<ImageResponse[]>($"/datasets/{dataset}/images", Ct))!.ShouldHaveSingleItem();
        photo.Status.ShouldBe("Rejected");
        photo.Rejection.ShouldBe("NotProcessed");

        // The answer comes after all: its files must not stay without an owner.
        await CleanedByMediaAsync(dataset, upload.Id, key);
        await CleanLeftoversAsync(later: TimeSpan.FromHours(26));
        foreach (var file in new[] { key, $"{key}.clean", $"{key}.thumb" })
        {
            (await ExistsAsync(file)).ShouldBeFalse(file);
        }
    }

    private sealed class LaterClock(TimeSpan later) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => DateTimeOffset.UtcNow + later;
    }

    private sealed class StorageThatIsDown : IBlobStorage
    {
        public Uri CreateUploadUrl(string key, string contentType, TimeSpan lifetime) => throw new NotSupportedException();

        public Uri CreateDownloadUrl(string key, TimeSpan lifetime) => throw new NotSupportedException();

        public Task<BlobInfo?> GetInfoAsync(string key, CancellationToken cancellationToken) => throw new HttpRequestException("down");

        public Task DeleteAsync(string key, CancellationToken cancellationToken) => throw new HttpRequestException("down");

        public Task DeleteFolderAsync(string folder, CancellationToken cancellationToken) => throw new HttpRequestException("down");

        public Task PutAsync(string key, byte[] content, string contentType, CancellationToken cancellationToken) => throw new HttpRequestException("down");
    }
}
