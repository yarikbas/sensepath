using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Persistence;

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

    private async Task<(HttpClient User, Guid Dataset, UploadResponse Upload, string Key)> StartedUploadAsync()
    {
        var user = await _api.CreateUploaderAsync();
        var created = await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Ключі", null, []), Ct);
        var dataset = (await created.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Id;
        var start = await user.PostAsJsonAsync($"/datasets/{dataset}/images", new StartUploadRequest("image/png", "keys.png"), Ct);
        var upload = (await start.Content.ReadFromJsonAsync<UploadResponse>(Ct))!;
        await PutAsync(upload.UploadUrl);
        return (user, dataset, upload, $"datasets/{dataset}/{upload.Id}");
    }

    private async Task<(HttpClient User, Guid Dataset, UploadResponse Upload, string Key)> UploadedAsync()
    {
        var photo = await StartedUploadAsync();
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
        await new Leftovers(scope.ServiceProvider.GetRequiredService<ICatalogStore>(), blobs ?? Blobs, _api.Labeling, new LaterClock(later)).CleanAsync(Ct);
    }

    private async Task CleanStaleUploadsAsync(TimeSpan later)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        await new StaleUploads(scope.ServiceProvider.GetRequiredService<ICatalogStore>(), new LaterClock(later)).CleanAsync(Ct);
    }

    private async Task<int> LeftoversOfAsync(Guid dataset)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<CatalogDb>().Leftovers.CountAsync(l => l.Target.Contains(dataset.ToString()), Ct);
    }

    [Fact]
    public async Task Everything_of_a_deleted_dataset_goes_also_when_storage_was_down_at_first()
    {
        var (user, dataset, upload, key) = await UploadedAsync();
        await CleanedByMediaAsync(dataset, upload.Id, key);
        var project = await _api.Labeling.CreateProjectAsync("Ключі", [], Ct);
        await using (var scope = _api.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
            (await db.Datasets.SingleAsync(d => d.Id == dataset, Ct)).StartLabeling(project, DateTimeOffset.UtcNow);
            await db.SaveChangesAsync(Ct);
        }

        var manifest = $"exports/{dataset}/manifest.json";
        await StoreAsync(manifest);

        (await user.DeleteAsync($"/datasets/{dataset}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await Should.ThrowAsync<AggregateException>(() => CleanLeftoversAsync(blobs: new StorageThatIsDown()));
        (await ExistsAsync($"{key}.clean")).ShouldBeTrue();

        await CleanLeftoversAsync(later: TimeSpan.FromMinutes(11));

        foreach (var file in new[] { $"{key}.clean", $"{key}.thumb", manifest })
        {
            (await ExistsAsync(file)).ShouldBeFalse(file);
        }

        _api.Labeling.Projects.ShouldNotContainKey(project);
        await CleanLeftoversAsync(later: TimeSpan.FromMinutes(61));
        (await LeftoversOfAsync(dataset)).ShouldBe(0);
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

        public Task PutAsync(string key, byte[] content, string contentType, CancellationToken cancellationToken) => throw new HttpRequestException("down");
    }
}
