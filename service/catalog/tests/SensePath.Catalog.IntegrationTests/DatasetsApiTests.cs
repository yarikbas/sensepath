using System.Net;
using System.Net.Http.Json;
using SensePath.Catalog.Api.Endpoints;

namespace SensePath.Catalog.IntegrationTests;

public sealed class DatasetsApiTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static string UniqueKey(string prefix) => $"{prefix}-{Guid.NewGuid():N}"[..30];

    private static async Task<DatasetResponse> CreateAsync(HttpClient client, string name, params Guid[] classIds)
    {
        var response = await client.PostAsJsonAsync("/datasets", new SaveDatasetRequest(name, null, classIds), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
    }

    [Fact]
    public async Task Created_dataset_is_a_draft_with_its_classes()
    {
        var user = factory.CreateClientFor();
        var keys = await user.CreateClassAsync(UniqueKey("keys"), "Ключі");

        var dataset = await CreateAsync(user, "Дім", keys.Id);
        var read = await user.GetFromJsonAsync<DatasetResponse>($"/datasets/{dataset.Id}", Ct);

        read!.Name.ShouldBe("Дім");
        read.Status.ShouldBe("Draft");
        read.Classes.Single().Name.ShouldBe("Ключі");
    }

    [Fact]
    public async Task Another_user_cannot_see_change_or_delete_a_dataset()
    {
        var owner = factory.CreateClientFor();
        var stranger = factory.CreateClientFor();
        var dataset = await CreateAsync(owner, "Приватне");

        (await stranger.GetAsync($"/datasets/{dataset.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await stranger.PutAsJsonAsync($"/datasets/{dataset.Id}", new SaveDatasetRequest("Моє", null, []), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await stranger.DeleteAsync($"/datasets/{dataset.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Someone_elses_personal_class_cannot_be_used()
    {
        var other = await factory.CreateClientFor().CreateClassAsync(UniqueKey("keys"));

        var response = await factory.CreateClientFor().PostAsJsonAsync("/datasets", new SaveDatasetRequest("Дім", null, [other.Id]), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("ClassNotFound");
    }

    [Fact]
    public async Task Dataset_can_be_renamed_and_its_classes_replaced()
    {
        var user = factory.CreateClientFor();
        var keys = await user.CreateClassAsync(UniqueKey("keys"));
        var cup = await user.CreateClassAsync(UniqueKey("cup"));
        var dataset = await CreateAsync(user, "Дім", keys.Id);

        var response = await user.PutAsJsonAsync($"/datasets/{dataset.Id}", new SaveDatasetRequest("Кухня", "Посуд", [cup.Id]), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var updated = (await response.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        updated.Name.ShouldBe("Кухня");
        updated.Description.ShouldBe("Посуд");
        updated.Classes.Select(c => c.Id).ShouldBe([cup.Id]);
    }

    [Fact]
    public async Task Deleted_dataset_is_gone()
    {
        var user = factory.CreateClientFor();
        var dataset = await CreateAsync(user, "Тимчасовий");

        (await user.DeleteAsync($"/datasets/{dataset.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await user.GetAsync($"/datasets/{dataset.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task List_is_searchable_sortable_and_paged()
    {
        var user = factory.CreateClientFor();
        foreach (var name in new[] { "Кухня", "ґудзики", "Гроші", "Кухонний посуд", "Ванна" })
        {
            await CreateAsync(user, name);
        }

        var page1 = await user.GetFromJsonAsync<DatasetPage>("/datasets?sort=name&pageSize=2&page=1", Ct);
        var page2 = await user.GetFromJsonAsync<DatasetPage>("/datasets?sort=name&pageSize=2&page=2", Ct);
        var search = await user.GetFromJsonAsync<DatasetPage>("/datasets?search=кух&sort=-name", Ct);
        var drafts = await user.GetFromJsonAsync<DatasetPage>("/datasets?status=Draft", Ct);
        var ready = await user.GetFromJsonAsync<DatasetPage>("/datasets?status=Ready", Ct);

        // Ukrainian alphabetical order, ignoring case: В, Г, Ґ, К; "Кухня" before "Кухонний" (н < о).
        page1!.Total.ShouldBe(5);
        page1.Items.Select(d => d.Name).ShouldBe(["Ванна", "Гроші"]);
        page2!.Items.Select(d => d.Name).ShouldBe(["ґудзики", "Кухня"]);
        search!.Items.Select(d => d.Name).ShouldBe(["Кухонний посуд", "Кухня"]);
        drafts!.Total.ShouldBe(5);
        ready!.Total.ShouldBe(0);
    }

    [Fact]
    public async Task Invalid_list_parameters_are_rejected()
    {
        var user = factory.CreateClientFor();

        (await user.GetAsync("/datasets?sort=password", Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await user.GetAsync("/datasets?pageSize=1000", Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await user.GetAsync("/datasets?status=Unknown", Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }
}
