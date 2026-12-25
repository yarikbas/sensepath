using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Persistence;

namespace SensePath.Catalog.IntegrationTests;

/// <summary>Who may do what: personal items belong to device users, training datasets to helpers, boxes also to annotators.</summary>
public sealed class RolesApiTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<Guid> CreateAsync(HttpClient client, string name, string kind)
    {
        var created = await client.PostAsJsonAsync("/classes", new CreateClassRequest($"thing-{Guid.NewGuid():N}"[..20], name), Ct);
        var cls = (await created.Content.ReadFromJsonAsync<ClassResponse>(Ct))!;
        var response = await client.PostAsJsonAsync("/datasets", new SaveDatasetRequest(name, null, [cls.Id], kind), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Id;
    }

    [Theory]
    [InlineData("user", "personal", "training")]
    [InlineData("helper", "training", "personal")]
    public async Task Each_role_keeps_only_its_own_kind_of_dataset(string role, string mine, string foreign)
    {
        var id = Guid.NewGuid();
        var both = factory.CreateClientFor(id);
        var visible = await CreateAsync(both, "Моє", mine);
        var hidden = await CreateAsync(both, "Чуже", foreign);
        var client = factory.CreateClientFor(id, role);

        (await client.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Ще", Kind: foreign), Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await client.GetFromJsonAsync<DatasetPage>("/datasets", Ct))!.Items.Select(d => d.Id).ShouldBe([visible]);
        (await client.GetAsync($"/datasets/{visible}", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await client.GetAsync($"/datasets/{hidden}", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await client.DeleteAsync($"/datasets/{hidden}", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);

        // Nothing is lost: the dataset is back together with the role.
        (await both.GetFromJsonAsync<DatasetPage>("/datasets", Ct))!.Total.ShouldBe(2);
    }

    [Fact]
    public async Task What_people_want_recognised_is_theirs_and_the_team_sees_only_how_many_want_it()
    {
        var id = Guid.NewGuid();
        var name = $"Парасоля {id:N}";
        var person = factory.CreateClientFor(id, "user");
        var wanted = await CreateAsync(person, name, "wanted");
        await CreateAsync(factory.CreateClientFor(null, "user"), name.ToUpperInvariant(), "wanted");

        var listed = (await person.GetFromJsonAsync<DatasetPage>("/datasets?kind=wanted", Ct))!.Items.Single();
        (listed.Id, listed.Kind).ShouldBe((wanted, "wanted"));
        listed.ClassIds.Count.ShouldBe(1);
        (await person.GetFromJsonAsync<DatasetPage>("/datasets?kind=personal", Ct))!.Items.ShouldBeEmpty();
        (await factory.CreateClientFor(id, "helper").GetAsync($"/datasets/{wanted}", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await factory.CreateClientFor(null, "admin").GetAsync($"/datasets/{wanted}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        (await person.GetAsync("/classes/wanted", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        var asked = (await factory.CreateClientFor(null, "annotator").GetFromJsonAsync<List<WantedClassResponse>>("/classes/wanted", Ct))!
            .Single(w => w.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
        asked.People.ShouldBe(2);

        (await person.DeleteAsync($"/datasets/{wanted}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Somebody_with_both_roles_lists_one_kind_at_a_time()
    {
        var both = factory.CreateClientFor();
        var item = await CreateAsync(both, "Мої ключі", "personal");
        var training = await CreateAsync(both, "Кухня", "training");

        (await both.GetFromJsonAsync<DatasetPage>("/datasets?kind=personal", Ct))!.Items.Select(d => d.Id).ShouldBe([item]);
        (await both.GetFromJsonAsync<DatasetPage>("/datasets?kind=training", Ct))!.Items.Select(d => d.Id).ShouldBe([training]);
        (await both.GetAsync("/datasets?kind=other", Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("user", "GET", "/starter")]
    [InlineData("user", "GET", "/labeling")]
    [InlineData("helper", "GET", "/labeling")]
    [InlineData("helper", "GET", "/review")]
    [InlineData("annotator", "GET", "/review")]
    [InlineData("annotator", "GET", "/datasets")]
    [InlineData("annotator", "POST", "/photo-consent")]
    [InlineData("support", "GET", "/datasets")]
    [InlineData("support", "GET", "/classes")]
    [InlineData("admin", "POST", "/photo-consent")]
    public async Task What_a_role_does_not_do_is_refused(string role, string method, string path)
    {
        using var request = new HttpRequestMessage(HttpMethod.Parse(method), path);

        (await factory.CreateClientFor(null, role).SendAsync(request, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Theory]
    [InlineData("annotator")]
    [InlineData("admin")]
    public async Task Somebody_who_labels_for_others_finds_the_dataset_and_sends_it_for_review(string role)
    {
        var (owner, dataset, image, key) = await ReadyToLabelAsync();
        var annotator = factory.CreateClientFor(null, role);
        (await annotator.GetFromJsonAsync<LabelingTaskResponse[]>("/labeling", Ct))!.ShouldNotContain(t => t.Id == dataset);

        var started = await (await owner.PostAsync($"/datasets/{dataset}/labeling", null, Ct)).Content.ReadFromJsonAsync<LabelingResponse>(Ct);

        (await annotator.GetFromJsonAsync<LabelingTaskResponse[]>("/labeling", Ct))!.ShouldContain(t => t.Id == dataset && t.Note == null);
        (await annotator.GetFromJsonAsync<LabelingResponse>($"/datasets/{dataset}/labeling", Ct))!.Total.ShouldBe(1);
        factory.Labeling.Label(started!.Url.Segments[2].TrimEnd('/'), image, new LabelBox(key, 0.1, 0.2, 0.3, 0.4));
        (await annotator.PostAsync($"/datasets/{dataset}/labeling/submit", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{dataset}", Ct))!.Status.ShouldBe("InReview");
        (await annotator.GetFromJsonAsync<LabelingTaskResponse[]>("/labeling", Ct))!.ShouldNotContain(t => t.Id == dataset);
    }

    [Fact]
    public async Task An_annotator_sees_nothing_of_a_dataset_that_is_not_being_labelled()
    {
        var (_, dataset, _, _) = await ReadyToLabelAsync();
        var annotator = factory.CreateClientFor(null, "annotator");

        (await annotator.GetAsync($"/datasets/{dataset}/labeling", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await annotator.PostAsync($"/datasets/{dataset}/labeling/submit", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await annotator.GetAsync($"/datasets/{dataset}/images", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>A helper's draft with one class and one cleaned photo.</summary>
    private async Task<(HttpClient Owner, Guid Dataset, Guid Image, string Key)> ReadyToLabelAsync()
    {
        var owner = factory.CreateClientFor(null, "helper");
        var key = $"cup-{Guid.NewGuid():N}"[..20];
        var cls = (await (await owner.PostAsJsonAsync("/classes", new CreateClassRequest(key, "Чашка"), Ct)).Content.ReadFromJsonAsync<ClassResponse>(Ct))!;
        var dataset = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Кухня", null, [cls.Id]), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Id;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var image = DatasetImage.Start((await db.Datasets.FindAsync([dataset], Ct))!, "image/jpeg", "cup.jpg", DateTimeOffset.UtcNow);
        image.MarkUploaded(100, DateTimeOffset.UtcNow);
        image.MarkProcessed(new ProcessedPhoto($"{image.ObjectKey}.clean", "image/jpeg", 90, 640, 480, $"{image.ObjectKey}.thumb", (ulong)Random.Shared.NextInt64(), 0), DateTimeOffset.UtcNow);
        db.Add(image);
        await db.SaveChangesAsync(Ct);
        return (owner, dataset, image.Id, key);
    }
}
