using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Persistence;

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
        var alice = factory.CreateClientFor();
        var bob = factory.CreateClientFor();
        var aliceKey = UniqueKey("keys");
        var created = await alice.PostAsJsonAsync("/classes", new CreateClassRequest(aliceKey, "Мої ключі"), Ct);
        created.StatusCode.ShouldBe(HttpStatusCode.Created);
        var aliceClass = (await created.Content.ReadFromJsonAsync<ClassResponse>(Ct))!;
        aliceClass.Library.ShouldBeFalse();
        created.Headers.Location!.ToString().ShouldBe($"/classes/{aliceClass.Id}");

        var aliceSees = (await alice.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Select(c => c.Key).ToList();
        var bobSees = (await bob.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Select(c => c.Key).ToList();

        aliceSees.ShouldContain("keys");
        aliceSees.ShouldContain(aliceKey);
        bobSees.ShouldContain("keys");
        bobSees.ShouldNotContain(aliceKey);
    }

    [Fact]
    public async Task Library_has_only_classes_with_photos()
    {
        var library = (await factory.CreateClientFor().GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Where(c => c.Library).ToList();

        library.Select(c => c.Key).Where(k => !k.StartsWith("thing-", StringComparison.Ordinal)).ShouldBe(["cup", "keys"], ignoreOrder: true, "banknotes and other classes without photos are gone");
        library.Single(c => c.Key == "keys").Name.ShouldBe("Ключі");
    }

    [Fact]
    public async Task Library_class_without_photos_stays_only_with_the_people_whose_datasets_use_it()
    {
        var user = factory.CreateClientFor();
        var key = UniqueKey("uah");
        Guid classId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
            var old = ObjectClass.CreateLibrary(key, "500 гривень", DateTimeOffset.UtcNow);
            db.Add(old);
            await db.SaveChangesAsync(Ct);
            classId = old.Id;
        }

        (await user.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Гроші", null, [classId]), Ct)).EnsureSuccessStatusCode();

        (await user.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Select(c => c.Key).ShouldContain(key);
        (await factory.CreateClientFor().GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Select(c => c.Key).ShouldNotContain(key);
    }

    [Fact]
    public async Task Nobody_adds_a_library_class_by_hand_because_it_would_have_no_photos()
    {
        var admin = factory.CreateClientFor(roles: "admin");

        var response = await admin.PostAsJsonAsync("/classes", new { key = UniqueKey("uah"), name = "1000 гривень", library = true }, Ct);

        (await response.Content.ReadFromJsonAsync<ClassResponse>(Ct))!.Library.ShouldBeFalse();
    }

    [Fact]
    public async Task Key_must_be_unique_among_the_classes_a_user_sees()
    {
        var user = factory.CreateClientFor();

        var response = await user.PostAsJsonAsync("/classes", new CreateClassRequest("cup", "Моя чашка"), Ct);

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
