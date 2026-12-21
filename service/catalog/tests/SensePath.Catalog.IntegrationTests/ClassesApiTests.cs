using System.Net;
using System.Net.Http.Json;
using SensePath.Catalog.Api.Endpoints;

namespace SensePath.Catalog.IntegrationTests;

public sealed class ClassesApiTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static string UniqueKey(string prefix) => $"{prefix}-{Guid.NewGuid():N}"[..30];

    [Fact]
    public async Task Anonymous_caller_is_rejected()
    {
        var response = await factory.CreateClient().GetAsync("/classes", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Token_signed_by_another_key_is_rejected()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new("Bearer", "eyJhbGciOiJSUzI1NiIsImtpZCI6InRlc3Qta2V5In0.eyJzdWIiOiIxIn0.c2lnbmF0dXJl");

        (await client.GetAsync("/classes", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task User_sees_library_classes_and_own_classes_but_not_others()
    {
        var admin = factory.CreateClientFor(roles: "admin");
        var alice = factory.CreateClientFor();
        var bob = factory.CreateClientFor();
        var libraryKey = UniqueKey("uah");
        var aliceKey = UniqueKey("keys");
        (await admin.PostAsJsonAsync("/classes", new CreateClassRequest(libraryKey, "500 гривень", Library: true), Ct)).StatusCode.ShouldBe(HttpStatusCode.Created);
        var created = await alice.PostAsJsonAsync("/classes", new CreateClassRequest(aliceKey, "Мої ключі"), Ct);
        created.StatusCode.ShouldBe(HttpStatusCode.Created);
        var aliceClass = (await created.Content.ReadFromJsonAsync<ClassResponse>(Ct))!;
        aliceClass.Library.ShouldBeFalse();
        created.Headers.Location!.ToString().ShouldBe($"/classes/{aliceClass.Id}");

        var aliceSees = (await alice.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Select(c => c.Key).ToList();
        var bobSees = (await bob.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Select(c => c.Key).ToList();

        aliceSees.ShouldContain(libraryKey);
        aliceSees.ShouldContain(aliceKey);
        bobSees.ShouldContain(libraryKey);
        bobSees.ShouldNotContain(aliceKey);
    }

    [Fact]
    public async Task Everyone_starts_with_the_starter_library_including_hryvnia_banknotes()
    {
        var classes = (await factory.CreateClientFor().GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!;
        var library = classes.Where(c => c.Library).ToDictionary(c => c.Key, c => c.Name);

        foreach (var note in new[] { 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000 })
        {
            library.ShouldContainKey($"uah-{note}");
        }

        library["uah-1"].ShouldBe("1 гривня");
        library["uah-2"].ShouldBe("2 гривні");
        library["uah-500"].ShouldBe("500 гривень");
        library["keys"].ShouldBe("Ключі");
        library.Keys.ShouldContain("wallet");
        library.Keys.ShouldContain("glasses");
    }

    [Fact]
    public async Task Only_an_admin_adds_library_classes()
    {
        var response = await factory.CreateClientFor().PostAsJsonAsync("/classes", new CreateClassRequest(UniqueKey("uah"), "1000 гривень", Library: true), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Key_must_be_unique_among_the_classes_a_user_sees()
    {
        var admin = factory.CreateClientFor(roles: "admin");
        var user = factory.CreateClientFor();
        var key = UniqueKey("cup");
        await admin.PostAsJsonAsync("/classes", new CreateClassRequest(key, "Чашка", Library: true), Ct);

        var response = await user.PostAsJsonAsync("/classes", new CreateClassRequest(key, "Моя чашка"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("ClassKeyTaken");
    }

    [Fact]
    public async Task Invalid_key_is_a_bad_request_with_a_code()
    {
        var response = await factory.CreateClientFor().PostAsJsonAsync("/classes", new CreateClassRequest("Мої Ключі", "Ключі"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidClassKey");
    }

    [Fact]
    public async Task Class_used_by_a_dataset_cannot_be_deleted()
    {
        var user = factory.CreateClientFor();
        var keys = await user.CreateClassAsync(UniqueKey("keys"));
        var spare = await user.CreateClassAsync(UniqueKey("spare"));
        await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Дім", null, [keys.Id]), Ct);

        (await user.DeleteAsync($"/classes/{keys.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await user.DeleteAsync($"/classes/{spare.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await factory.CreateClientFor().DeleteAsync($"/classes/{keys.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}

internal static class CatalogClientExtensions
{
    public static async Task<ClassResponse> CreateClassAsync(this HttpClient client, string key, string name = "Клас")
    {
        var response = await client.PostAsJsonAsync("/classes", new CreateClassRequest(key, name), TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<ClassResponse>(TestContext.Current.CancellationToken))!;
    }
}
