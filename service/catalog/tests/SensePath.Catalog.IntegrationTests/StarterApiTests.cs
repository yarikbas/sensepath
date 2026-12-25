using System.Net;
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

/// <summary>A service of its own: one test changes what the release brings.</summary>
public sealed class StarterFixture : IAsyncLifetime
{
    public CatalogApiFactory Api { get; } = new();

    public ValueTask InitializeAsync() => Api.InitializeAsync();

    public ValueTask DisposeAsync() => Api.DisposeAsync();
}

public sealed class StarterApiTests(StarterFixture fixture) : IClassFixture<StarterFixture>
{
    private readonly CatalogApiFactory _api = fixture.Api;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private Guid StarterId => _api.Starter.DatasetId;

    private static async Task<StarterResponse> StarterAsync(HttpClient user) => (await user.GetFromJsonAsync<StarterResponse>("/starter", Ct))!;

    private async Task<List<DatasetReady>> AnnouncedAsync(Guid datasetId)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        var rows = await scope.ServiceProvider.GetRequiredService<CatalogDb>().Set<OutboxMessage>()
            .Where(m => m.Topic == "catalog.dataset-events" && m.Key == datasetId.ToString()).OrderBy(m => m.OccurredAt).ToListAsync(Ct);
        return [.. rows.Select(r => EventEnvelope.Parser.ParseFrom(r.Payload).Payload.Unpack<DatasetReady>())];
    }

    private async Task<bool> DownloadsAsync(Uri? url)
    {
        using var browser = new HttpClient();
        return (await browser.GetAsync(url, Ct)).IsSuccessStatusCode;
    }

    [Fact]
    public async Task Everyone_sees_the_ready_dataset_with_photos_of_every_class()
    {
        var starter = await StarterAsync(_api.CreateClientFor());

        (starter.DatasetId, starter.Name, starter.Ready).ShouldBe((StarterId, "Побутові речі", true));
        starter.Classes.Select(c => c.Key).ShouldBe(["keys", "cup"], ignoreOrder: true);
        starter.Classes.ShouldAllBe(c => c.Photos >= 2);
        foreach (var c in starter.Classes)
        {
            (await DownloadsAsync(c.PreviewUrl)).ShouldBeTrue();
        }
    }

    [Fact]
    public async Task Every_photo_names_its_author_and_licence()
    {
        var photos = (await _api.CreateClientFor().GetFromJsonAsync<StarterPhotoResponse[]>("/starter/photos", Ct))!;

        photos.Length.ShouldBeGreaterThanOrEqualTo(3);
        photos.ShouldAllBe(p => p.Author == "Автор" && p.License == "CC BY 2.0" && p.Page.Host == "example.org" && p.ThumbnailUrl != null);
    }

    [Fact]
    public async Task Ready_dataset_is_announced_for_training_and_credits_nobody()
    {
        var ready = (await AnnouncedAsync(StarterId))[0];

        ready.Starter.ShouldBeTrue();
        ready.ImageCount.ShouldBe(3);
        ready.AnnotationCount.ShouldBe(4);
        ready.LabeledImageCount.ShouldBe(0);
        ready.ApprovedBy.ShouldBeEmpty();
        ready.Classes.Select(c => c.Key).ShouldBe(["cup", "keys"]);
    }

    [Fact]
    public async Task Anyone_opens_the_ready_dataset_but_nobody_changes_it()
    {
        foreach (var user in new[] { _api.CreateClientFor(), _api.CreateClientFor(roles: "admin") })
        {
            (await user.GetAsync($"/datasets/{StarterId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
            (await user.GetAsync($"/datasets/{StarterId}/images", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
            (await user.DeleteAsync($"/datasets/{StarterId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await user.PutAsJsonAsync($"/datasets/{StarterId}", new SaveDatasetRequest("Моє", null, []), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        }
    }

    [Fact]
    public async Task A_dataset_of_catalogue_things_needs_no_check_and_has_only_their_photos()
    {
        var user = _api.CreateClientFor();
        var cup = (await StarterAsync(user)).Classes.Single(c => c.Key == "cup");

        var copy = await SentAsync(user, "Мої чашки", [cup.Id]);

        (copy.Name, copy.Status).ShouldBe(("Мої чашки", "Ready"));
        copy.Classes.ShouldHaveSingleItem().Key.ShouldBe("cup");
        var photos = (await user.GetFromJsonAsync<AnnotatedImageResponse[]>($"/datasets/{copy.Id}/annotations", Ct))!;
        photos.Length.ShouldBe(cup.Photos);
        photos.ShouldAllBe(p => p.Boxes.Count == 1 && p.Boxes[0].ClassId == cup.Id);
        // The authors must be named wherever the photos go, also in an export of the copy.
        photos.ShouldAllBe(p => p.Credit != null && p.Credit.Author != null && p.Credit.License != "");
        var ready = (await AnnouncedAsync(copy.Id)).ShouldHaveSingleItem();
        (ready.Starter, ready.LabeledImageCount, ready.ApprovedBy, ready.ImageCount).ShouldBe((false, 0, "", cup.Photos));
        (await _api.CreateClientFor().GetAsync($"/datasets/{copy.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>A helper's dataset of catalogue things.</summary>
    private static async Task<DatasetResponse> SentAsync(HttpClient user, string name, IReadOnlyCollection<Guid> classes)
    {
        var response = await SendAsync(user, name, classes);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient user, string name, IReadOnlyCollection<Guid> classes)
    {
        var created = (await (await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest(name, null, classes), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        return await user.PostAsync($"/datasets/{created.Id}/send", null, Ct);
    }

    [Fact]
    public async Task Photos_stored_before_credits_were_kept_get_them_with_the_next_start()
    {
        var user = _api.CreateClientFor();
        var classes = (await StarterAsync(user)).Classes.Select(c => c.Id).ToList();
        var copy = await SentAsync(user, "Старий набір", classes);
        await using (var scope = _api.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<CatalogDb>().Set<DatasetImage>()
                .Where(i => i.DatasetId == copy.Id).ExecuteUpdateAsync(s => s.SetProperty(i => i.Credit, (PhotoCredit?)null), Ct);
        }

        await _api.RunStarterImportAsync();

        (await user.GetFromJsonAsync<AnnotatedImageResponse[]>($"/datasets/{copy.Id}/annotations", Ct))!.ShouldAllBe(p => p.Credit != null);
    }

    [Fact]
    public async Task Deleting_a_dataset_leaves_the_photos_to_everyone_else()
    {
        var user = _api.CreateClientFor();
        var classes = (await StarterAsync(user)).Classes.Select(c => c.Id).ToList();
        var copy = await SentAsync(user, "Набір", classes);

        (await user.DeleteAsync($"/datasets/{copy.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await _api.CleanLeftoversAsync();

        foreach (var photo in (await user.GetFromJsonAsync<StarterPhotoResponse[]>("/starter/photos", Ct))!)
        {
            (await DownloadsAsync(photo.ThumbnailUrl)).ShouldBeTrue();
        }
    }

    [Fact]
    public async Task Import_changes_nothing_when_run_again_and_takes_over_what_a_new_release_brings()
    {
        var user = _api.CreateClientFor();
        var classes = (await StarterAsync(user)).Classes.Select(c => c.Id).ToList();
        var copy = await SentAsync(user, "До випуску", classes);
        var before = (await AnnouncedAsync(StarterId)).Count;

        (await _api.RunStarterImportAsync()).ShouldBeTrue();
        (await AnnouncedAsync(StarterId)).Count.ShouldBe(before);

        var plate = _api.Starter.Photo("plate.jpg", StarterFolder.Box("plate"), StarterFolder.Box("keys"));
        await using (var scope = _api.Services.CreateAsyncScope())
        {
            var release = new StarterContent(
                StarterId, "Побутові речі", "Для тестів", [new("cup", "Чашка"), new("keys", "Ключі"), new("plate", "Тарілка")], [.. _api.Starter.Photos.Skip(1), plate]);
            var import = ActivatorUtilities.CreateInstance<StarterImport>(scope.ServiceProvider, new Release(release));
            (await import.RunAsync(Ct)).ShouldBeFalse("the new photo has to be cleaned first");
            (await StarterAsync(user)).Ready.ShouldBeFalse();
            (await (await SendAsync(user, "Набір", [(await StarterAsync(user)).Classes[0].Id])).Content.ReadAsStringAsync(Ct))
                .ShouldContain("StarterNotReady");
            await _api.CleanStarterPhotosAsync();
        }

        await using (var scope = _api.Services.CreateAsyncScope())
        {
            var release = new StarterContent(
                StarterId, "Побутові речі", "Для тестів", [new("cup", "Чашка"), new("keys", "Ключі"), new("plate", "Тарілка")], [.. _api.Starter.Photos.Skip(1), plate]);
            var import = ActivatorUtilities.CreateInstance<StarterImport>(scope.ServiceProvider, new Release(release));
            (await import.RunAsync(Ct)).ShouldBeTrue();
        }

        var starter = await StarterAsync(user);
        (starter.Ready, starter.Photos).ShouldBe((true, 3));
        starter.Classes.Single(c => c.Key == "plate").Photos.ShouldBe(1);
        (await user.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Select(c => c.Key).ShouldContain("plate");

        // The photo that the release left out is still in the copy, and so is its author.
        var kept = (await user.GetFromJsonAsync<AnnotatedImageResponse[]>($"/datasets/{copy.Id}/annotations", Ct))!;
        kept.Length.ShouldBe(3);
        kept.ShouldAllBe(p => p.Credit != null);

        await _api.ImportStarterAsync(); // back to what the other tests expect
    }

    private sealed class Release(StarterContent content) : IStarterContent
    {
        public StarterContent? Content => content;

        public Task<byte[]> ReadPhotoAsync(StarterPhoto photo, CancellationToken cancellationToken) => Task.FromResult<byte[]>([0xFF, 0xD8, 0xFF, 5]);
    }
}
