using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Catalog.Api.Endpoints;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Common.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.IntegrationTests;

/// <summary>"Мої ключі" vs any keys: a personal item is a dataset of one class whose cleaned photos become the device's references.</summary>
public sealed class PersonalItemsApiTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<(HttpClient Owner, Guid ClassId, string ClassKey)> OwnerWithClassAsync()
    {
        var owner = factory.CreateClientFor();
        var key = $"keys-{Guid.NewGuid():N}"[..20];
        var cls = (await (await owner.PostAsJsonAsync("/classes", new CreateClassRequest(key, "Ключі"), Ct)).Content.ReadFromJsonAsync<ClassResponse>(Ct))!;
        return (owner, cls.Id, key);
    }

    private async Task<List<string>> AddCleanPhotosAsync(Guid datasetId, int count, ulong? sameHash = null)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var entity = await db.Datasets.SingleAsync(d => d.Id == datasetId, Ct);
        var keys = new List<string>();
        for (var i = 0; i < count; i++)
        {
            var image = DatasetImage.Start(entity, "image/jpeg", $"{i}.jpg", DateTimeOffset.UtcNow);
            image.MarkUploaded(100, DateTimeOffset.UtcNow);
            image.MarkProcessed(new ProcessedPhoto($"{image.ObjectKey}.clean", "image/jpeg", 90, 640, 480, $"{image.ObjectKey}.thumb", sameHash ?? (ulong)Random.Shared.NextInt64(), 0), DateTimeOffset.UtcNow);
            keys.Add($"{image.ObjectKey}.clean");
            db.Add(image);
        }

        await db.SaveChangesAsync(Ct);
        return keys;
    }

    private async Task<T?> OutboxEventAsync<T>(Guid datasetId)
        where T : Google.Protobuf.IMessage<T>, new()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var rows = await db.Set<OutboxMessage>().Where(m => m.Topic == "catalog.dataset-events" && m.Key == datasetId.ToString()).ToListAsync(Ct);
        var type = new T().Descriptor.FullName;
        var envelope = rows.Select(r => EventEnvelope.Parser.ParseFrom(r.Payload)).LastOrDefault(e => e.EventType == type);
        return envelope is null ? default : envelope.Payload.Unpack<T>();
    }

    private static async Task<string> CodeOf(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct)).GetProperty("code").GetString()!;

    [Fact]
    public async Task A_personal_item_is_a_dataset_of_one_class()
    {
        var (owner, classId, _) = await OwnerWithClassAsync();

        var created = await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Мої ключі", null, [classId], "personal"), Ct);

        created.StatusCode.ShouldBe(HttpStatusCode.Created);
        var item = (await created.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        item.Kind.ShouldBe("personal");
        var page = (await owner.GetFromJsonAsync<DatasetPage>("/datasets", Ct))!;
        page.Items.ShouldContain(d => d.Id == item.Id && d.Kind == "personal");

        var two = await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Мої речі", null, [classId, Guid.NewGuid()], "personal"), Ct);
        two.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task The_list_shows_each_item_by_its_first_cleaned_photo()
    {
        var (owner, classId, _) = await OwnerWithClassAsync();
        var item = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Мої ключі", null, [classId], "personal"), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        (await owner.GetFromJsonAsync<DatasetPage>("/datasets?kind=personal", Ct))!.Items.Single().Cover.ShouldBeNull();

        await AddCleanPhotosAsync(item.Id, 2);

        var photos = (await owner.GetFromJsonAsync<List<ImageResponse>>($"/datasets/{item.Id}/images", Ct))!;
        var cover = (await owner.GetFromJsonAsync<DatasetPage>("/datasets?kind=personal", Ct))!.Items.Single().Cover;
        cover.ShouldNotBeNull().AbsolutePath.ShouldBe(photos[0].ThumbnailUrl!.AbsolutePath);
    }

    [Fact]
    public async Task Marking_ready_announces_the_reference_photos()
    {
        var (owner, classId, classKey) = await OwnerWithClassAsync();
        var item = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Мої ключі", null, [classId], "personal"), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;

        await AddCleanPhotosAsync(item.Id, 2);
        var tooFew = await owner.PostAsync($"/datasets/{item.Id}/personal/ready", null, Ct);
        tooFew.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await CodeOf(tooFew)).ShouldBe("TooFewPhotos");

        await AddCleanPhotosAsync(item.Id, 1);
        var ready = await owner.PostAsync($"/datasets/{item.Id}/personal/ready", null, Ct);

        ready.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await ready.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Status.ShouldBe("Ready");
        var announced = (await OutboxEventAsync<PersonalItemReady>(item.Id))!;
        announced.Name.ShouldBe("Мої ключі");
        announced.ClassKey.ShouldBe(classKey);
        announced.Bucket.ShouldBe("catalog-images");
        announced.PhotoKeys.Count.ShouldBe(3);
        announced.PhotoKeys.ShouldAllBe(k => k.EndsWith(".clean", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Copies_of_one_photo_are_not_photos_from_different_sides()
    {
        var (owner, classId, _) = await OwnerWithClassAsync();
        var item = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Мої ключі", null, [classId], "personal"), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        await AddCleanPhotosAsync(item.Id, 3, sameHash: 0xABCD);

        var copies = await owner.PostAsync($"/datasets/{item.Id}/personal/ready", null, Ct);

        copies.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await CodeOf(copies)).ShouldBe("TooFewPhotos");
        await AddCleanPhotosAsync(item.Id, 2);
        (await owner.PostAsync($"/datasets/{item.Id}/personal/ready", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await OutboxEventAsync<PersonalItemReady>(item.Id))!.PhotoKeys.Count.ShouldBe(3, "the device needs each picture once");
    }

    [Fact]
    public async Task An_admin_cannot_read_another_persons_personal_item_or_its_photos()
    {
        var (owner, classId, _) = await OwnerWithClassAsync();
        var item = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Мої ключі", null, [classId], "personal"), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        await AddCleanPhotosAsync(item.Id, 3);

        // A personal item holds photos of the owner's own belongings; admins moderate training data, not these.
        var admin = factory.CreateClientFor(roles: "admin");

        (await admin.GetAsync($"/datasets/{item.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await admin.GetAsync($"/datasets/{item.Id}/images", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task An_admin_still_reads_another_persons_training_dataset()
    {
        var (owner, classId, _) = await OwnerWithClassAsync();
        var dataset = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Дім", null, [classId]), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        dataset.Kind.ShouldBe("training");

        // Moderation of training datasets must keep working: admins approve and review them.
        var admin = factory.CreateClientFor(roles: "admin");

        (await admin.GetAsync($"/datasets/{dataset.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Reopening_and_deleting_a_ready_item_tell_the_devices()
    {
        var (owner, classId, _) = await OwnerWithClassAsync();
        var item = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Мої ключі", null, [classId], "personal"), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        await AddCleanPhotosAsync(item.Id, 3);
        (await owner.PostAsync($"/datasets/{item.Id}/personal/ready", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

        var reopened = await owner.PostAsync($"/datasets/{item.Id}/personal/reopen", null, Ct);
        reopened.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await reopened.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Status.ShouldBe("Draft");
        (await OutboxEventAsync<PersonalItemRemoved>(item.Id)).ShouldNotBeNull();
        (await OutboxEventAsync<DatasetDeleted>(item.Id)).ShouldBeNull();

        (await owner.DeleteAsync($"/datasets/{item.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await OutboxEventAsync<DatasetDeleted>(item.Id)).ShouldNotBeNull();
    }

    [Fact]
    public async Task A_personal_item_cannot_go_to_the_check_and_a_training_dataset_cannot_be_marked_personal()
    {
        var (owner, classId, _) = await OwnerWithClassAsync();
        var item = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Мої ключі", null, [classId], "personal"), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        var dataset = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Дім", null, [classId]), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        await AddCleanPhotosAsync(item.Id, 3);

        (await CodeOf(await owner.PostAsync($"/datasets/{item.Id}/send", null, Ct))).ShouldBe("PersonalItem");
        dataset.Kind.ShouldBe("training");
        (await CodeOf(await owner.PostAsync($"/datasets/{dataset.Id}/personal/ready", null, Ct))).ShouldBe("NotPersonalItem");
    }
}
