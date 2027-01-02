using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Catalog.Infrastructure.Starter;
using SensePath.Messaging;

namespace SensePath.Catalog.IntegrationTests;

/// <summary>More things for the catalogue, in packs that lie outside the release.</summary>
public sealed class CataloguePacksTests(StarterFixture fixture) : IClassFixture<StarterFixture>
{
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 7];

    private readonly CatalogApiFactory _api = fixture.Api;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static StarterPhoto Photo(params string[] things) => new(
        Guid.NewGuid(), "photo.webp", [.. things.Select(StarterFolder.Box)], "Open Images V7", "Автор", new("https://example.org/p"), "CC BY 2.0", new("https://example.org/by"),
        new PhotoPlace("photos-0.tar", 512, Jpeg.Length, Convert.ToHexStringLower(SHA256.HashData(Jpeg))));

    private async Task<bool> RunAsync(FakePacks packs)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        return await ActivatorUtilities.CreateInstance<CataloguePackImport>(scope.ServiceProvider, packs).RunAsync(Ct);
    }

    private static async Task<StarterResponse> CatalogueAsync(HttpClient user) => (await user.GetFromJsonAsync<StarterResponse>("/starter", Ct))!;

    private static async Task<HttpResponseMessage> SendAsync(HttpClient user, Guid thing)
    {
        var created = (await (await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Набір", null, [thing]), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        return await user.PostAsync($"/datasets/{created.Id}/send", null, Ct);
    }

    [Fact]
    public async Task Packs_add_their_things_one_after_another()
    {
        var user = _api.CreateClientFor();
        var before = await CatalogueAsync(user);
        var both = Photo("teapot", "kettle"); // the kettle comes with the second pack only
        var first = new StarterContent(Guid.NewGuid(), "Кухня 1", null, [new("teapot", "Чайник для заварювання")], [Photo("teapot"), both]);
        var second = new StarterContent(Guid.NewGuid(), "Кухня 2", null, [new("kettle", "Електрочайник"), new("cup", "Чашка")], [Photo("kettle", "cup")]);
        var packs = new FakePacks(first, second);

        (await RunAsync(packs)).ShouldBeFalse("media has to clean the photos first");
        var things = (await user.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!;
        things.ShouldNotContain(c => c.Key == "kettle", "the second pack waits for the first");
        // Everything that was there before stays usable while a pack is being prepared.
        (await CatalogueAsync(user)).Ready.ShouldBeTrue();
        (await CatalogueAsync(user)).Classes.ShouldNotContain(c => c.Key == "teapot");
        (await SendAsync(user, before.Classes[0].Id)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await (await SendAsync(user, things.Single(c => c.Key == "teapot").Id)).Content.ReadAsStringAsync(Ct)).ShouldContain("StarterNotReady");

        for (var i = 0; i < 5 && !await RunAsync(packs); i++)
        {
            await _api.CleanStarterPhotosAsync(first.Id);
            await _api.CleanStarterPhotosAsync(second.Id);
        }

        (await RunAsync(packs)).ShouldBeTrue();
        var after = await CatalogueAsync(user);
        after.Photos.ShouldBe(before.Photos + 3);
        after.Classes.Single(c => c.Key == "teapot").Photos.ShouldBe(2);
        after.Classes.Single(c => c.Key == "kettle").Photos.ShouldBe(2, "the photo of the first pack shows a kettle too");
        after.Classes.Single(c => c.Key == "cup").Photos.ShouldBe(before.Classes.Single(c => c.Key == "cup").Photos + 1);
        packs.Read.ShouldBe(3, "a photo is fetched once");

        var sent = await SendAsync(user, after.Classes.Single(c => c.Key == "kettle").Id);
        sent.StatusCode.ShouldBe(HttpStatusCode.OK);
        var set = (await sent.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        (await user.GetFromJsonAsync<AnnotatedImageResponse[]>($"/datasets/{set.Id}/annotations", Ct))!.ShouldAllBe(p => p.Credit != null);

        // Nobody trains on a whole pack: people take the things they need.
        await using var scope = _api.Services.CreateAsyncScope();
        var keys = new[] { first.Id.ToString(), second.Id.ToString() };
        (await scope.ServiceProvider.GetRequiredService<CatalogDb>().Set<OutboxMessage>()
            .AnyAsync(m => m.Topic == "catalog.dataset-events" && keys.Contains(m.Key), Ct)).ShouldBeFalse();
    }

    [Fact]
    public async Task A_page_of_credits_has_the_photos_of_packs_too()
    {
        var pack = new StarterContent(Guid.NewGuid(), "Сад", null, [new("rake", "Граблі")], [Photo("rake")]);
        var packs = new FakePacks(pack);
        while (!await RunAsync(packs))
        {
            await _api.CleanStarterPhotosAsync(pack.Id);
        }

        var page = (await _api.CreateClientFor().GetFromJsonAsync<StarterPhotoPage>("/starter/photos", Ct))!;

        page.Items.Count.ShouldBe(page.Total);
        page.Items.ShouldContain(p => p.Id == pack.Photos[0].Id && p.Author == "Автор");
        (await _api.CreateClientFor().GetFromJsonAsync<StarterPhotoPage>("/starter/photos?page=2", Ct))!.Items.ShouldBeEmpty();
    }

    [Fact]
    public async Task Packs_are_read_over_http_a_piece_of_an_archive_at_a_time()
    {
        var photo = Photo("rake");
        var web = new FakeWeb(new StarterContent(Guid.NewGuid(), "Сад", null, [new("rake", "Граблі")], [photo]));
        var packs = new HttpCataloguePacks(web, Options.Create(new CataloguePackOptions { Url = "https://packs.test/site", Token = "secret" }));

        (await packs.AllAsync(Ct)).ShouldHaveSingleItem().Photos.ShouldHaveSingleItem().Place.ShouldBe(photo.Place);
        (await packs.ReadPhotoAsync(photo, Ct)).ShouldBe(Jpeg);

        web.Asked.Select(r => r.Address).ShouldBe(["https://packs.test/site/packs.json", "https://packs.test/site/photos-0.tar"]);
        web.Asked[1].Range.ShouldBe("bytes=512-515");
        web.Asked.ShouldAllBe(r => r.Authorization == "Bearer secret");
    }

    [Fact]
    public async Task A_photo_that_changed_on_the_way_is_refused()
    {
        var photo = Photo("rake");
        var broken = photo with { Place = photo.Place! with { Sha256 = new string('0', 64) } };
        var packs = new HttpCataloguePacks(new FakeWeb(), Options.Create(new CataloguePackOptions { Url = "https://packs.test/site/" }));

        await Should.ThrowAsync<InvalidDataException>(() => packs.ReadPhotoAsync(broken, Ct));
    }

    [Fact]
    public async Task Without_an_address_there_are_no_packs()
    {
        var web = new FakeWeb();
        var packs = new HttpCataloguePacks(web, Options.Create(new CataloguePackOptions()));

        (await packs.AllAsync(Ct)).ShouldBeEmpty();
        web.Asked.ShouldBeEmpty();
    }

    private sealed class FakePacks(params StarterContent[] packs) : ICataloguePacks
    {
        public int Read { get; private set; }

        public Task<IReadOnlyList<StarterContent>> AllAsync(CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<StarterContent>>(packs);

        public Task<byte[]> ReadPhotoAsync(StarterPhoto photo, CancellationToken cancellationToken)
        {
            Read++;
            return Task.FromResult(Jpeg);
        }
    }

    private sealed record Request(string Address, string? Range, string? Authorization);

    private sealed class FakeWeb(params StarterContent[] packs) : HttpMessageHandler, IHttpClientFactory
    {
        public List<Request> Asked { get; } = [];

        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Asked.Add(new(request.RequestUri!.ToString(), request.Headers.Range?.ToString(), request.Headers.Authorization?.ToString()));
            return Task.FromResult(request.Headers.Range is null
                ? new HttpResponseMessage { Content = JsonContent.Create(packs, options: JsonSerializerOptions.Web) }
                : new HttpResponseMessage(HttpStatusCode.PartialContent) { Content = new ByteArrayContent(Jpeg) { Headers = { ContentType = new MediaTypeHeaderValue("application/x-tar") } } });
        }
    }
}
