using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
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

/// <summary>A helper sends a dataset, annotators check its photos one by one, and it is ready for training.</summary>
public sealed class CheckingApiTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly Guid _annotatorId = Guid.NewGuid();

    private HttpClient Annotator => factory.CreateClientFor(_annotatorId, "annotator");

    private sealed record Setup(HttpClient Owner, Guid Id, ClassResponse Thing, Guid[] Photos)
    {
        public BoxResponse Box => new(Thing.Id, 0.1, 0.2, 0.3, 0.4);
    }

    /// <summary>A helper's draft with one class of their own and cleaned photos of it.</summary>
    private async Task<Setup> DraftAsync(int photos = 2, ulong[]? hashes = null, string name = "Ключі", Guid[]? alsoClasses = null, bool oneStillProcessing = false)
    {
        // Photos of different tests must not look alike: only new photos earn a discount.
        hashes ??= [.. Enumerable.Range(0, photos).Select(_ => (ulong)Random.Shared.NextInt64())];
        var owner = factory.CreateClientFor(null, "helper");
        var thing = await owner.CreateClassAsync($"thing-{Guid.NewGuid():N}"[..20], name);
        var created = await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Дім", null, [thing.Id, .. alsoClasses ?? []]), Ct);
        var dataset = (await created.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        return new Setup(owner, dataset.Id, thing, await AddPhotosAsync(dataset.Id, thing.Id, hashes, oneStillProcessing));
    }

    private async Task<Guid[]> AddPhotosAsync(Guid datasetId, Guid? classId, ulong[] hashes, bool oneStillProcessing = false)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var dataset = await db.Datasets.SingleAsync(d => d.Id == datasetId, Ct);
        var ids = new List<Guid>();
        for (var i = 0; i < hashes.Length + (oneStillProcessing ? 1 : 0); i++)
        {
            var image = DatasetImage.Start(dataset, "image/jpeg", $"{i}.jpg", DateTimeOffset.UtcNow, classId);
            image.MarkUploaded(100, DateTimeOffset.UtcNow);
            if (i < hashes.Length)
            {
                image.MarkProcessed(new ProcessedPhoto($"{image.ObjectKey}.clean", "image/jpeg", 90, 640, 480, $"{image.ObjectKey}.thumb", hashes[i], 0), DateTimeOffset.UtcNow);
                ids.Add(image.Id);
            }

            db.Add(image);
        }

        await db.SaveChangesAsync(Ct);
        return [.. ids];
    }

    private static async Task<string> SendAsync(Setup s, bool publish = false)
    {
        var response = await s.Owner.PostAsJsonAsync($"/datasets/{s.Id}/send", new SendDatasetRequest(publish), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Status;
    }

    private static Task<HttpResponseMessage> AcceptAsync(HttpClient annotator, Guid photo, params BoxResponse[] boxes) =>
        annotator.PutAsJsonAsync($"/labeling/photos/{photo}", new DecidePhotoRequest(boxes), Ct);

    private static Task<HttpResponseMessage> RefuseAsync(HttpClient annotator, Guid photo, string reason, string? note = null) =>
        annotator.PutAsJsonAsync($"/labeling/photos/{photo}", new DecidePhotoRequest(Refusal: reason, Note: note), Ct);

    private static Task<HttpResponseMessage> CorrectAsync(HttpClient annotator, Guid photo, Guid wrong, string key, string name) =>
        annotator.PutAsJsonAsync($"/labeling/photos/{photo}/classes/{wrong}", new CreateClassRequest(key, name), Ct);

    private static async Task<CheckPhotoResponse?> NextAsync(HttpClient annotator, Guid? insteadOf = null)
    {
        var response = await annotator.PostAsync($"/labeling/next{(insteadOf is { } id ? $"?insteadOf={id}" : "")}", null, Ct);
        return response.StatusCode == HttpStatusCode.NoContent ? null : await response.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<CheckPhotoResponse>(Ct);
    }

    private async Task<Setup> SentAsync(int photos = 2, ulong[]? hashes = null, string name = "Ключі", Guid[]? alsoClasses = null, bool publish = false)
    {
        var s = await DraftAsync(photos, hashes, name, alsoClasses);
        (await SendAsync(s, publish)).ShouldBe("Labeling");
        return s;
    }

    /// <summary>Accepts every photo; with the last one the dataset finishes by itself.</summary>
    private async Task FinishAsync(Setup s)
    {
        foreach (var photo in s.Photos)
        {
            (await AcceptAsync(Annotator, photo, s.Box)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        }
    }

    private Task<List<DatasetReady>> AnnouncedAsync(Guid dataset) => EventsAsync<DatasetReady>(dataset);

    private async Task<List<T>> EventsAsync<T>(Guid dataset)
        where T : Google.Protobuf.IMessage<T>, new()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var rows = await scope.ServiceProvider.GetRequiredService<CatalogDb>().Set<OutboxMessage>()
            .Where(m => m.Topic == "catalog.dataset-events" && m.Key == dataset.ToString()).ToListAsync(Ct);
        return [.. rows.Select(r => EventEnvelope.Parser.ParseFrom(r.Payload)).OrderBy(e => e.OccurredAt.ToDateTimeOffset())
            .Where(e => e.Payload.Is(new T().Descriptor)).Select(e => e.Payload.Unpack<T>())];
    }

    /// <summary>What annotators have earned with a dataset so far, one number for each announcement.</summary>
    private async Task<int[]> EarnedAsync(Guid dataset) =>
        [.. (await EventsAsync<PhotosChecked>(dataset)).Select(e => e.CheckedBy.ShouldHaveSingleItem().BoxCount)];

    /// <summary>What a trainer reads: the description of the version announced last.</summary>
    private async Task<JsonElement> ManifestAsync(Guid dataset) => await ManifestAsync((await AnnouncedAsync(dataset))[^1].ManifestKey);

    private async Task<JsonElement> ManifestAsync(string key)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        using var http = new HttpClient();
        var url = scope.ServiceProvider.GetRequiredService<IBlobStorage>().CreateDownloadUrl(key, TimeSpan.FromMinutes(1));
        return await http.GetFromJsonAsync<JsonElement>(url, Ct);
    }

    private static async Task ReopenAsync(Setup s) => (await s.Owner.PostAsync($"/datasets/{s.Id}/reopen", null, Ct)).EnsureSuccessStatusCode();

    private static async Task<string> CodeOf(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("code").GetString()!;

    private static async Task<DatasetResponse> DatasetAsync(Setup s) => (await s.Owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{s.Id}", Ct))!;

    private static async Task<ImageResponse[]> ImagesAsync(Setup s) => (await s.Owner.GetFromJsonAsync<ImageResponse[]>($"/datasets/{s.Id}/images", Ct))!;

    private async Task<StarterClassResponse[]> CatalogueAsync() => [.. (await factory.CreateClientFor().GetFromJsonAsync<StarterResponse>("/starter", Ct))!.Classes];

    private async Task<StarterClassResponse> CupOfTheCatalogueAsync() => (await CatalogueAsync()).Single(c => c.Key == "cup");

    /// <summary>Everything other tests have left waiting is decided, so that the next photos are those of this test.</summary>
    private async Task EmptyTheQueueAsync()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<CatalogDb>().Set<DatasetImage>().Where(i => i.Check == PhotoCheck.Waiting)
            .ExecuteUpdateAsync(i => i.SetProperty(x => x.Check, PhotoCheck.Refused), Ct);
    }

    [Fact]
    public async Task An_annotator_gets_photos_one_by_one_and_with_the_last_the_dataset_is_ready()
    {
        await EmptyTheQueueAsync();
        var s = await SentAsync();
        (await Annotator.GetFromJsonAsync<CheckSummaryResponse>("/labeling", Ct))!.Waiting.ShouldBe(2);

        var first = (await NextAsync(Annotator))!;
        s.Photos.ShouldContain(first.Id);
        (first.ClassId, first.Check, first.Width, first.Boxes.Count).ShouldBe((s.Thing.Id, "Waiting", 640, 0));
        first.DownloadUrl.ShouldNotBeNull();
        first.Classes.ShouldHaveSingleItem().Name.ShouldBe("Ключі");
        (await NextAsync(Annotator))!.Id.ShouldBe(first.Id, "a reloaded page shows the same photo");
        (await AcceptAsync(Annotator, first.Id, s.Box)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await DatasetAsync(s)).Status.ShouldBe("Labeling");
        var second = (await NextAsync(Annotator))!;
        second.Id.ShouldNotBe(first.Id);
        (await AcceptAsync(Annotator, second.Id, s.Box)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await NextAsync(Annotator)).ShouldBeNull();
        (await DatasetAsync(s)).Status.ShouldBe("Ready");
        var ready = (await AnnouncedAsync(s.Id)).ShouldHaveSingleItem();
        (ready.ImageCount, ready.AnnotationCount, ready.LabeledImageCount).ShouldBe((2, 2, 2));
        var share = ready.CheckedBy.ShouldHaveSingleItem();
        (share.AnnotatorId, share.BoxCount, ready.ChecksAnnounced).ShouldBe((_annotatorId.ToString(), 2, true));
        ready.ManifestKey.ShouldStartWith($"exports/{s.Id}/");
    }

    [Fact]
    public async Task Other_things_of_the_catalogue_on_the_photo_get_boxes_too()
    {
        var cup = await CupOfTheCatalogueAsync();
        var name = $"Ключі {Guid.NewGuid():N}";
        var s = await SentAsync(name: name, publish: true);
        (await Annotator.GetFromJsonAsync<ClassResponse[]>("/labeling/classes", Ct))!
            .ShouldContain(c => c.Id == cup.Id && c.Library);
        var cupBox = new BoxResponse(cup.Id, 0.5, 0.5, 0.2, 0.2);

        (await CodeOf(await AcceptAsync(Annotator, s.Photos[0], cupBox))).ShouldBe("NoBoxes", "what the photo is for has to be on it");
        (await AcceptAsync(Annotator, s.Photos[0], s.Box, cupBox)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var again = (await Annotator.GetFromJsonAsync<CheckPhotoResponse>($"/labeling/photos/{s.Photos[0]}", Ct))!;
        again.Classes.ShouldHaveSingleItem().Id.ShouldBe(s.Thing.Id);
        again.Others.ShouldHaveSingleItem().Id.ShouldBe(cup.Id);
        again.Boxes.ShouldBe([s.Box, cupBox], ignoreOrder: true);

        (await AcceptAsync(Annotator, s.Photos[1], s.Box)).EnsureSuccessStatusCode();
        var ready = (await AnnouncedAsync(s.Id)).ShouldHaveSingleItem();
        ready.AnnotationCount.ShouldBe(2, "the model of this dataset does not learn cups");
        (await ManifestAsync(s.Id)).GetProperty("images").EnumerateArray().SelectMany(i => i.GetProperty("boxes").EnumerateArray())
            .Select(b => b.GetProperty("label").GetString()).ShouldAllBe(l => l == s.Thing.Key);
        (await DatasetAsync(s)).Classes.ShouldHaveSingleItem().Id.ShouldBe(s.Thing.Id);
        (await CupOfTheCatalogueAsync()).Photos.ShouldBe(cup.Photos + 1, "the catalogue has one more photo of a cup");
        (await s.Owner.GetFromJsonAsync<AnnotatedImageResponse[]>($"/datasets/{s.Id}/annotations", Ct))!
            .SelectMany(i => i.Boxes).ShouldAllBe(b => b.ClassId == s.Thing.Id);

        await ReopenAsync(s);
        (await s.Owner.PutAsJsonAsync($"/datasets/{s.Id}", new SaveDatasetRequest("Нова назва", null, [s.Thing.Id]), Ct)).EnsureSuccessStatusCode();
        (await CupOfTheCatalogueAsync()).Photos.ShouldBe(cup.Photos + 1, "a new name of the dataset changes no photo");
        (await s.Owner.DeleteAsync($"/datasets/{s.Id}", Ct)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Two_annotators_get_different_photos_and_can_ask_for_another()
    {
        await EmptyTheQueueAsync();
        var s = await SentAsync(photos: 3);
        var others = Enumerable.Range(0, 5).Select(_ => factory.CreateClientFor(null, "annotator")).ToList();

        var given = await Task.WhenAll(others.Select(o => NextAsync(o)));

        given.OfType<CheckPhotoResponse>().Select(p => p.Id).ShouldBe(s.Photos, ignoreOrder: true, "three photos for five people");
        var lucky = given.ToList().FindIndex(p => p is not null);
        (await AcceptAsync(others[lucky], given[lucky]!.Id, s.Box)).EnsureSuccessStatusCode();
        (await NextAsync(others[lucky])).ShouldBeNull("the other two are on somebody's screen");

        var more = await SentAsync(photos: 1);
        var mine = (await NextAsync(others[lucky]))!;
        mine.Id.ShouldBe(more.Photos[0]);
        (await NextAsync(others[lucky], insteadOf: mine.Id))!.Id.ShouldBe(mine.Id, "there is no other");
        var added = await SentAsync(photos: 1);
        (await NextAsync(others[lucky], insteadOf: mine.Id))!.Id.ShouldBe(added.Photos[0]);
        (await NextAsync(factory.CreateClientFor(null, "annotator")))!.Id.ShouldBe(mine.Id, "the first is free again");
    }

    [Fact]
    public async Task Of_two_people_with_one_photo_the_last_hears_that_it_is_taken()
    {
        var s = await SentAsync();
        (await AcceptAsync(Annotator, s.Photos[0], s.Box)).EnsureSuccessStatusCode();

        var late = factory.CreateClientFor(null, "annotator");
        var refused = await RefuseAsync(late, s.Photos[0], "Unclear");

        refused.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CodeOf(refused)).ShouldBe("PhotoTaken");
        (await ImagesAsync(s)).Single(i => i.Id == s.Photos[0]).Check.ShouldBe("Accepted");
        (await CodeOf(await AcceptAsync(late, Guid.NewGuid(), s.Box))).ShouldBe("PhotoTakenBack", "a deleted photo");
    }

    [Fact]
    public async Task A_thing_marked_several_times_has_one_box()
    {
        var s = await SentAsync();

        (await AcceptAsync(Annotator, s.Photos[0], s.Box, s.Box, s.Box with { X = s.Box.X + 0.001 })).EnsureSuccessStatusCode();

        (await Annotator.GetFromJsonAsync<CheckPhotoResponse>($"/labeling/photos/{s.Photos[0]}", Ct))!.Boxes.ShouldHaveSingleItem().ShouldBe(s.Box);
    }

    [Fact]
    public async Task Two_last_photos_decided_at_once_still_finish_the_dataset()
    {
        var s = await SentAsync(photos: 6);

        var answers = await Task.WhenAll(s.Photos.Select(p => AcceptAsync(factory.CreateClientFor(null, "annotator"), p, s.Box)));

        answers.ShouldAllBe(a => a.StatusCode == HttpStatusCode.NoContent);
        (await DatasetAsync(s)).Status.ShouldBe("Ready");
        var ready = (await AnnouncedAsync(s.Id)).ShouldHaveSingleItem();
        ready.CheckedBy.Count.ShouldBe(6);
        ready.CheckedBy.ShouldAllBe(c => c.BoxCount == 1);
    }

    [Fact]
    public async Task Nobody_checks_their_own_photos()
    {
        await EmptyTheQueueAsync();
        var me = Guid.NewGuid();
        var both = factory.CreateClientFor(me, "helper", "annotator");
        var thing = await both.CreateClassAsync($"thing-{Guid.NewGuid():N}"[..20], "Ключі");
        var dataset = (await (await both.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Дім", null, [thing.Id]), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        var photo = (await AddPhotosAsync(dataset.Id, thing.Id, [1]))[0];
        (await both.PostAsync($"/datasets/{dataset.Id}/send", null, Ct)).EnsureSuccessStatusCode();

        (await NextAsync(both)).ShouldBeNull();
        var summary = (await both.GetFromJsonAsync<CheckSummaryResponse>("/labeling", Ct))!;
        (summary.Waiting, summary.OwnWaiting).ShouldBe((0, 1));
        (await RefuseAsync(both, photo, "Unclear")).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task The_history_shows_decisions_and_lets_change_them_until_the_dataset_is_done()
    {
        var s = await SentAsync(photos: 4);
        (await AcceptAsync(Annotator, s.Photos[0], s.Box)).EnsureSuccessStatusCode();
        (await RefuseAsync(Annotator, s.Photos[1], "Other", " Це малюнок ")).EnsureSuccessStatusCode();
        (await RefuseAsync(Annotator, s.Photos[2], "Unsuitable")).EnsureSuccessStatusCode();

        var history = (await Annotator.GetFromJsonAsync<PastDecisionPage>("/labeling/history", Ct))!;

        history.Total.ShouldBe(3);
        history.Items.Select(i => i.Id).ShouldBe([s.Photos[2], s.Photos[1], s.Photos[0]]);
        history.Items.ShouldAllBe(i => i.CanChange && i.Classes.Single() == "Ключі");
        (history.Items[1].Refusal, history.Items[1].RefusalNote).ShouldBe(("Other", "Це малюнок"));
        history.Items[0].ThumbnailUrl.ShouldBeNull("nobody has to see it twice");
        history.Items[2].ThumbnailUrl.ShouldNotBeNull();
        (await ImagesAsync(s)).Single(i => i.Id == s.Photos[1]).RefusalNote.ShouldBe("Це малюнок");

        (await Annotator.GetFromJsonAsync<CheckPhotoResponse>($"/labeling/photos/{s.Photos[0]}", Ct))!.Boxes.ShouldHaveSingleItem().ShouldBe(s.Box);
        (await factory.CreateClientFor(null, "annotator").GetAsync($"/labeling/photos/{s.Photos[0]}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await RefuseAsync(Annotator, s.Photos[0], "TooSmall")).EnsureSuccessStatusCode();
        (await AcceptAsync(Annotator, s.Photos[3], s.Box)).EnsureSuccessStatusCode();

        (await DatasetAsync(s)).Status.ShouldBe("Ready");
        (await Annotator.GetFromJsonAsync<PastDecisionPage>("/labeling/history", Ct))!.Items.ShouldAllBe(i => !i.CanChange);
        (await CodeOf(await AcceptAsync(Annotator, s.Photos[0], s.Box))).ShouldBe("PhotoTaken");
        (await Annotator.GetFromJsonAsync<PastDecisionPage>("/labeling/history?page=2", Ct))!.Items.ShouldBeEmpty();
    }

    [Fact]
    public async Task Checked_photos_the_owner_agreed_to_publish_are_in_the_catalogue_for_everybody()
    {
        var name = $"Парасоля {Guid.NewGuid():N}";
        var s = await SentAsync(photos: 2, name: name, publish: true);
        (await CatalogueAsync()).ShouldNotContain(c => c.Name == name, "nothing is there before the check");
        (await AcceptAsync(Annotator, s.Photos[0], s.Box)).EnsureSuccessStatusCode();
        (await RefuseAsync(Annotator, s.Photos[1], "Unclear")).EnsureSuccessStatusCode();
        (await DatasetAsync(s)).PublishesPhotos.ShouldBeTrue();

        var umbrella = (await CatalogueAsync()).Single(c => c.Name == name);
        umbrella.Photos.ShouldBe(1);
        umbrella.PreviewUrl.ShouldNotBeNull();
        var stranger = factory.CreateClientFor(null, "helper");
        (await stranger.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Single(c => c.Id == umbrella.Id).Library.ShouldBeTrue();
        var theirs = (await (await stranger.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Чужий", null, [umbrella.Id]), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;
        var other = new Setup(stranger, theirs.Id, s.Thing, []);
        (await SendAsync(other)).ShouldBe("Ready");
        var copy = (await ImagesAsync(other)).ShouldHaveSingleItem();
        (copy.FromCatalogue, copy.FileName).ShouldBe((true, null));
        (await AnnouncedAsync(theirs.Id)).Single().CheckedBy.ShouldBeEmpty();

        // The owner changes their mind: the photo leaves the catalogue and every dataset that took it.
        (await s.Owner.PostAsync($"/datasets/{s.Id}/reopen", null, Ct)).EnsureSuccessStatusCode();
        (await SendAsync(s)).ShouldBe("Ready");
        (await CatalogueAsync()).ShouldNotContain(c => c.Name == name);
        (await ImagesAsync(other)).ShouldBeEmpty();
        (await stranger.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.ShouldContain(c => c.Id == umbrella.Id, "their dataset still names it");
    }

    [Fact]
    public async Task Photos_not_published_stay_with_their_owner_and_deleting_takes_published_ones_away()
    {
        var name = $"Рушник {Guid.NewGuid():N}";
        await FinishAsync(await SentAsync(photos: 1, name: name));
        (await CatalogueAsync()).ShouldNotContain(c => c.Name == name);

        var s = await SentAsync(photos: 1, name: name, publish: true);
        await FinishAsync(s);
        (await CatalogueAsync()).ShouldContain(c => c.Name == name);
        (await s.Owner.DeleteAsync($"/datasets/{s.Id}", Ct)).EnsureSuccessStatusCode();
        (await CatalogueAsync()).ShouldNotContain(c => c.Name == name);
    }

    [Fact]
    public async Task The_second_person_who_publishes_a_thing_adds_photos_to_the_same_class()
    {
        var name = $"Чайник {Guid.NewGuid():N}";
        await FinishAsync(await SentAsync(photos: 1, name: name, publish: true));
        var second = await DraftAsync(photos: 1, name: name.ToUpperInvariant());

        (await SendAsync(second, publish: true)).ShouldBe("Labeling");
        var joined = (await DatasetAsync(second)).Classes.ShouldHaveSingleItem();
        await FinishAsync(second with { Thing = second.Thing with { Id = joined.Id } });

        joined.Library.ShouldBeTrue();
        (await CatalogueAsync()).Single(c => c.Id == joined.Id).Photos.ShouldBe(2);
        (await AnnouncedAsync(second.Id)).Single().ImageCount.ShouldBe(2, "it learns from the first person's photo too");
    }

    [Fact]
    public async Task A_changed_dataset_leaves_the_description_a_training_has_started_with_as_it_was()
    {
        var s = await SentAsync(photos: 2);
        await FinishAsync(s);
        await ReopenAsync(s);
        (await s.Owner.DeleteAsync($"/datasets/{s.Id}/images/{s.Photos[1]}", Ct)).EnsureSuccessStatusCode();
        (await SendAsync(s)).ShouldBe("Ready");

        var announced = await AnnouncedAsync(s.Id);

        announced.Count.ShouldBe(2);
        (await ManifestAsync(announced[0].ManifestKey)).GetProperty("images").GetArrayLength().ShouldBe(2);
        (await ManifestAsync(announced[1].ManifestKey)).GetProperty("images").GetArrayLength().ShouldBe(1);
    }

    [Fact]
    public async Task The_trainer_gets_accepted_photos_with_their_boxes_and_no_refused_ones()
    {
        var s = await SentAsync(photos: 2);
        (await RefuseAsync(Annotator, s.Photos[1], "NotThere")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await FinishAsync(s with { Photos = [s.Photos[0]] });

        var manifest = await ManifestAsync(s.Id);
        manifest.GetProperty("datasetId").GetGuid().ShouldBe(s.Id);
        manifest.GetProperty("classes").EnumerateArray().ShouldHaveSingleItem().GetProperty("name").GetString().ShouldBe("Ключі");
        var photo = manifest.GetProperty("images").EnumerateArray().ShouldHaveSingleItem();
        photo.GetProperty("id").GetGuid().ShouldBe(s.Photos[0]);
        photo.GetProperty("key").GetString().ShouldEndWith(".clean");
        var box = photo.GetProperty("boxes").EnumerateArray().ShouldHaveSingleItem();
        (box.GetProperty("label").GetString(), box.GetProperty("x").GetDouble()).ShouldBe((s.Thing.Key, 0.1));

        var images = (await s.Owner.GetFromJsonAsync<ImageResponse[]>($"/datasets/{s.Id}/images", Ct))!;
        (images.Single(i => i.Id == s.Photos[1]).Check, images.Single(i => i.Id == s.Photos[1]).Refusal).ShouldBe(("Refused", "NotThere"));
    }

    [Fact]
    public async Task Things_of_the_catalogue_and_own_photos_mix_in_one_dataset()
    {
        var cup = await CupOfTheCatalogueAsync();
        var s = await SentAsync(photos: 1, alsoClasses: [cup.Id]);

        await FinishAsync(s);

        var ready = (await AnnouncedAsync(s.Id)).ShouldHaveSingleItem();
        ready.ImageCount.ShouldBe(1 + cup.Photos);
        ready.Classes.Select(c => c.Key).ShouldBe(["cup", s.Thing.Key]);
        (ready.LabeledImageCount, ready.CheckedBy.Single().BoxCount).ShouldBe((1, 1), "nobody earns anything for the catalogue");
        ready.AnnotationCount.ShouldBeGreaterThan(1);
    }

    [Fact]
    public async Task A_dataset_waits_for_its_photos()
    {
        var processing = await DraftAsync(oneStillProcessing: true);
        (await CodeOf(await processing.Owner.PostAsync($"/datasets/{processing.Id}/send", null, Ct))).ShouldBe("PhotosProcessing");

        var empty = await DraftAsync(photos: 0);
        var refused = await empty.Owner.PostAsync($"/datasets/{empty.Id}/send", null, Ct);
        refused.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        var problem = await refused.Content.ReadFromJsonAsync<JsonElement>(Ct);
        problem.GetProperty("code").GetString().ShouldBe("ClassWithoutPhotos");
        problem.GetProperty("classes").EnumerateArray().Select(c => c.GetString()).ShouldBe(["Ключі"]);
        (await DatasetAsync(empty)).Status.ShouldBe("Draft");
    }

    [Fact]
    public async Task The_list_of_datasets_says_what_is_inside_and_how_far_the_check_is()
    {
        var s = await DraftAsync(photos: 3);
        (await s.Owner.PostAsync($"/datasets/{s.Id}/send", null, Ct)).EnsureSuccessStatusCode();
        (await RefuseAsync(Annotator, s.Photos[0], "Unclear")).EnsureSuccessStatusCode();

        var summary = (await s.Owner.GetFromJsonAsync<DatasetPage>("/datasets", Ct))!.Items.ShouldHaveSingleItem();

        summary.Classes.ShouldBe(["Ключі"]);
        (summary.Photos, summary.Checked).ShouldBe((3, 1));
        (await s.Owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{s.Id}", Ct))!.Classes.ShouldHaveSingleItem().Library.ShouldBeFalse();
    }

    [Fact]
    public async Task Pressing_send_twice_sends_once()
    {
        var s = await DraftAsync(alsoClasses: [(await CupOfTheCatalogueAsync()).Id]);

        var answers = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => s.Owner.PostAsync($"/datasets/{s.Id}/send", null, Ct)));

        answers.Count(a => a.StatusCode == HttpStatusCode.OK).ShouldBe(1);
        answers.Count(a => a.StatusCode == HttpStatusCode.Conflict).ShouldBe(4);
        (await s.Owner.GetFromJsonAsync<ImageResponse[]>($"/datasets/{s.Id}/images", Ct))!.Length.ShouldBe(2 + (await CupOfTheCatalogueAsync()).Photos);
    }

    [Fact]
    public async Task A_dataset_whose_class_is_left_without_photos_goes_back_by_itself()
    {
        var cup = await CupOfTheCatalogueAsync();
        var s = await SentAsync(alsoClasses: [cup.Id]);
        foreach (var photo in s.Photos)
        {
            (await RefuseAsync(Annotator, photo, "Unclear")).EnsureSuccessStatusCode();
        }

        var returned = await DatasetAsync(s);
        (returned.Status, returned.ReviewNote).ShouldBe(("Draft", "Ключі"));
        (await s.Owner.GetFromJsonAsync<DatasetPage>("/datasets?status=Draft", Ct))!.Items.Single().Returned.ShouldBeTrue();
        (await ImagesAsync(s)).Length.ShouldBe(2, "photos of the catalogue join again when it is sent");
        (await AnnouncedAsync(s.Id)).ShouldBeEmpty();

        var added = await AddPhotosAsync(s.Id, s.Thing.Id, [(ulong)Random.Shared.NextInt64()]);
        (await SendAsync(s)).ShouldBe("Labeling");
        (await DatasetAsync(s)).ReviewNote.ShouldBeNull();
        await FinishAsync(s with { Photos = added });
        (await AnnouncedAsync(s.Id)).ShouldHaveSingleItem().ImageCount.ShouldBe(1 + cup.Photos, "only the new photo had to be checked");
    }

    [Fact]
    public async Task A_decision_must_make_sense()
    {
        var s = await SentAsync();
        var foreign = await SentAsync();

        (await CodeOf(await AcceptAsync(Annotator, s.Photos[0]))).ShouldBe("NoBoxes");
        (await CodeOf(await AcceptAsync(Annotator, s.Photos[0], foreign.Box))).ShouldBe("UnknownLabel");
        (await CodeOf(await AcceptAsync(Annotator, s.Photos[0], s.Box with { Width = 2 }))).ShouldBe("InvalidBox");
        (await CodeOf(await AcceptAsync(Annotator, s.Photos[0], s.Box with { Width = 0.0001 }))).ShouldBe("InvalidBox");
        (await CodeOf(await AcceptAsync(Annotator, s.Photos[0], [.. Enumerable.Repeat(s.Box, 501)]))).ShouldBe("TooManyBoxes");
        (await CodeOf(await RefuseAsync(Annotator, s.Photos[0], "Ugly"))).ShouldBe("InvalidRefusal");
        (await CodeOf(await RefuseAsync(Annotator, s.Photos[0], "Other"))).ShouldBe("InvalidNote");
        (await ImagesAsync(s)).ShouldAllBe(p => p.Check == "Waiting");
    }

    [Fact]
    public async Task Every_decision_earns_once_also_a_refusal_and_when_the_owner_takes_the_dataset_back_or_deletes_it()
    {
        var s = await SentAsync(photos: 4);
        (await AcceptAsync(Annotator, s.Photos[0], s.Box, s.Box with { X = 0.5 })).EnsureSuccessStatusCode();
        (await RefuseAsync(Annotator, s.Photos[1], "Unclear")).EnsureSuccessStatusCode();
        (await EarnedAsync(s.Id)).ShouldBeEmpty("the annotator can still change the decision");
        await ReopenAsync(s);
        (await EarnedAsync(s.Id)).ShouldBe([3]);

        await SendAsync(s);
        await FinishAsync(s with { Photos = s.Photos[2..] });
        (await EarnedAsync(s.Id)).ShouldBe([3, 2]);
        await ReopenAsync(s);
        await SendAsync(s);
        (await EarnedAsync(s.Id)).ShouldBe([3, 2], "nothing new was checked");

        var deleted = await SentAsync();
        (await RefuseAsync(Annotator, deleted.Photos[0], "NotThere")).EnsureSuccessStatusCode();
        (await deleted.Owner.DeleteAsync($"/datasets/{deleted.Id}", Ct)).EnsureSuccessStatusCode();
        (await EarnedAsync(deleted.Id)).ShouldBe([1]);

        var returned = await SentAsync(photos: 1);
        (await RefuseAsync(Annotator, returned.Photos[0], "NotThere")).EnsureSuccessStatusCode();
        (await EarnedAsync(returned.Id)).ShouldBe([1]);
    }

    [Fact]
    public async Task Other_boxes_on_a_checked_photo_are_checked_again()
    {
        var name = $"Глечик {Guid.NewGuid():N}";
        var s = await SentAsync(photos: 2, name: name, publish: true);
        await FinishAsync(s);
        await ReopenAsync(s);

        (await SaveLabelsAsync(s, 0, null, s.Box)).EnsureSuccessStatusCode();
        (await ImagesAsync(s)).ShouldAllBe(i => i.Check == "Accepted", "these are the boxes it had");
        (await SaveLabelsAsync(s, 0, null, s.Box with { Width = 0.9 })).EnsureSuccessStatusCode();

        (await ImagesAsync(s)).Single(i => i.Id == s.Photos[0]).Check.ShouldBe("Waiting");
        (await CatalogueAsync()).Single(c => c.Name == name).Photos.ShouldBe(1, "nobody has checked the other one");
        (await SendAsync(s, publish: true)).ShouldBe("Labeling");
        (await AcceptAsync(factory.CreateClientFor(null, "annotator"), s.Photos[0], s.Box)).EnsureSuccessStatusCode();
        (await DatasetAsync(s)).Status.ShouldBe("Ready");
        (await CatalogueAsync()).Single(c => c.Name == name).Photos.ShouldBe(2);
    }

    [Fact]
    public async Task A_class_that_leaves_takes_photos_of_an_archive_that_show_nothing_else()
    {
        var cup = await CupOfTheCatalogueAsync();
        var s = await DraftAsync(photos: 1, alsoClasses: [cup.Id]);
        var archive = await AddPhotosAsync(s.Id, null, [.. Enumerable.Range(0, 3).Select(_ => (ulong)Random.Shared.NextInt64())]);
        var all = s with { Photos = [.. s.Photos, .. archive] };
        var ofCup = s.Box with { ClassId = cup.Id };
        (await SaveLabelsAsync(all, 0, null, ofCup)).EnsureSuccessStatusCode();
        (await SaveLabelsAsync(all, 1, null, ofCup)).EnsureSuccessStatusCode();
        (await SaveLabelsAsync(all, 2, null, ofCup, s.Box)).EnsureSuccessStatusCode();
        await SendAsync(all);
        foreach (var (photo, boxes) in new[] { (all.Photos[0], new[] { ofCup }), (archive[0], [ofCup]), (archive[1], [ofCup, s.Box]) })
        {
            (await AcceptAsync(Annotator, photo, boxes)).EnsureSuccessStatusCode();
        }

        await ReopenAsync(all);
        (await s.Owner.PutAsJsonAsync($"/datasets/{s.Id}", new SaveDatasetRequest("Дім", null, [s.Thing.Id]), Ct)).EnsureSuccessStatusCode();

        var left = await ImagesAsync(all);
        left.Select(i => (i.Id, i.Check)).ShouldBe([(all.Photos[0], "Waiting"), (archive[1], "Accepted"), (archive[2], "Waiting")], ignoreOrder: true);
    }

    [Fact]
    public async Task A_refused_photo_can_still_earn_its_owner_a_discount_later()
    {
        var hash = (ulong)Random.Shared.NextInt64();
        var refused = await SentAsync(photos: 2, hashes: [hash, (ulong)Random.Shared.NextInt64()]);
        (await RefuseAsync(Annotator, refused.Photos[0], "NotThere")).EnsureSuccessStatusCode();
        await FinishAsync(refused with { Photos = refused.Photos[1..] });
        var again = await SentAsync(photos: 1, hashes: [hash]);
        await ReopenAsync(refused);

        await FinishAsync(again);

        (await AnnouncedAsync(again.Id)).ShouldHaveSingleItem().LabeledImageCount.ShouldBe(1);
    }

    [Fact]
    public async Task A_wanted_thing_is_no_longer_wanted_once_the_catalogue_has_its_photos()
    {
        var name = $"Лійка {Guid.NewGuid():N}";
        var personId = Guid.NewGuid();
        var person = factory.CreateClientFor(personId, "user");
        var own = await person.CreateClassAsync($"liika-{Guid.NewGuid():N}"[..20], name.ToUpperInvariant());
        var created = await person.PostAsJsonAsync("/datasets", new SaveDatasetRequest(name, null, [own.Id], "wanted"), Ct);
        var wanted = (await created.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Id;
        await CollectAsync();
        (await person.GetFromJsonAsync<DatasetResponse>($"/datasets/{wanted}", Ct))!.Status.ShouldBe("Draft");

        await FinishAsync(await SentAsync(photos: 1, name: name, publish: true));
        await CollectAsync();
        await CollectAsync();

        var thing = (await CatalogueAsync()).Single(c => c.Name == name);
        var found = (await person.GetFromJsonAsync<DatasetResponse>($"/datasets/{wanted}", Ct))!;
        (found.Status, found.Classes.ShouldHaveSingleItem().Id).ShouldBe(("Ready", thing.Id));
        (await person.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.ShouldNotContain(c => c.Id == own.Id);
        (await Annotator.GetFromJsonAsync<List<WantedClassResponse>>("/classes/wanted", Ct))!.ShouldNotContain(w => w.Name == name);
        (await EventsAsync<WantedThingCollected>(wanted)).ShouldHaveSingleItem().ClassKey.ShouldBe(thing.Key);
        (await CodeOf(await factory.CreateClientFor(personId, "user", "helper").PostAsync($"/datasets/{wanted}/reopen", null, Ct))).ShouldBe("WrongStatus");
    }

    private async Task CollectAsync()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<CatalogService>().CollectWantedAsync(Ct);
    }

    [Fact]
    public async Task Slang_becomes_the_class_of_the_catalogue_only_in_this_dataset()
    {
        var cup = await CupOfTheCatalogueAsync();
        var s = await SentAsync(photos: 2, name: "Кухлик");
        (await AcceptAsync(Annotator, s.Photos[0], s.Box)).EnsureSuccessStatusCode();
        var other = (await (await s.Owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Інший", null, [s.Thing.Id]), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;

        var answer = await CorrectAsync(Annotator, s.Photos[0], s.Thing.Id, "chashka", " чашка ");

        (await answer.Content.ReadFromJsonAsync<ClassResponse>(Ct))!.Id.ShouldBe(cup.Id);
        var photo = (await Annotator.GetFromJsonAsync<CheckPhotoResponse>($"/labeling/photos/{s.Photos[0]}", Ct))!;
        photo.Classes.ShouldHaveSingleItem().Id.ShouldBe(cup.Id);
        (photo.ClassId, photo.Boxes.ShouldHaveSingleItem().ClassId).ShouldBe((cup.Id, cup.Id));
        (await s.Owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{other.Id}", Ct))!.Classes.ShouldHaveSingleItem().Name.ShouldBe("Кухлик");
    }

    [Fact]
    public async Task A_corrected_name_nobody_has_yet_makes_a_class_for_the_owner_and_the_wrong_one_goes()
    {
        var s = await SentAsync(photos: 1, name: "Мобілка");
        var key = $"telefon-{Guid.NewGuid():N}"[..20];

        (await CorrectAsync(Annotator, s.Photos[0], s.Thing.Id, key, "Мобільний телефон")).EnsureSuccessStatusCode();

        var own = (await s.Owner.GetFromJsonAsync<ClassResponse[]>("/classes", Ct))!.Where(c => !c.Library);
        own.ShouldHaveSingleItem().Name.ShouldBe("Мобільний телефон");
        (await DatasetAsync(s)).Classes.ShouldHaveSingleItem().Key.ShouldBe(key);
    }

    [Fact]
    public async Task A_misspelled_name_is_corrected_in_place_and_the_catalogue_keeps_its_names()
    {
        var cup = await CupOfTheCatalogueAsync();
        var s = await SentAsync(photos: 1, name: "ключі", alsoClasses: [cup.Id]);

        (await CorrectAsync(Annotator, s.Photos[0], s.Thing.Id, s.Thing.Key, "Ключі")).EnsureSuccessStatusCode();

        (await DatasetAsync(s)).Classes.Single(c => c.Id == s.Thing.Id).Name.ShouldBe("Ключі");
        (await CodeOf(await CorrectAsync(Annotator, s.Photos[0], cup.Id, "x", "Кухлик"))).ShouldBe("LibraryClass");
    }

    [Fact]
    public async Task A_ready_dataset_can_be_changed_and_needs_no_second_check_of_the_same_photos()
    {
        var cup = await CupOfTheCatalogueAsync();
        var s = await SentAsync(photos: 1);
        await FinishAsync(s);

        (await s.Owner.PostAsync($"/datasets/{s.Id}/reopen", null, Ct)).EnsureSuccessStatusCode();
        (await s.Owner.PutAsJsonAsync($"/datasets/{s.Id}", new SaveDatasetRequest("Дім", null, [s.Thing.Id, cup.Id]), Ct)).EnsureSuccessStatusCode();
        (await SendAsync(s)).ShouldBe("Ready");

        var events = await AnnouncedAsync(s.Id);
        events.Count.ShouldBe(2);
        (events[1].ImageCount, events[1].LabeledImageCount).ShouldBe((1 + cup.Photos, 0));
    }

    [Fact]
    public async Task A_class_that_leaves_the_draft_takes_its_photos_along()
    {
        var cup = await CupOfTheCatalogueAsync();
        var s = await DraftAsync();

        (await s.Owner.PutAsJsonAsync($"/datasets/{s.Id}", new SaveDatasetRequest("Дім", null, [cup.Id]), Ct)).EnsureSuccessStatusCode();

        (await s.Owner.GetFromJsonAsync<ImageResponse[]>($"/datasets/{s.Id}/images", Ct))!.ShouldBeEmpty();
        (await s.Owner.DeleteAsync($"/classes/{s.Thing.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Annotators_reach_only_photos_that_wait_for_them()
    {
        var draft = await DraftAsync();
        var sent = await SentAsync();

        (await CodeOf(await AcceptAsync(Annotator, draft.Photos[0], draft.Box))).ShouldBe("PhotoTakenBack");
        (await Annotator.GetAsync($"/labeling/photos/{sent.Photos[0]}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await Annotator.GetAsync($"/datasets/{sent.Id}/images", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await AcceptAsync(sent.Owner, sent.Photos[0], sent.Box)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await factory.CreateClientFor(null, "helper").PostAsync($"/datasets/{draft.Id}/send", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    private static Task<HttpResponseMessage> SaveLabelsAsync(Setup s, int photo, PhotoCreditResponse? credit, params BoxResponse[] boxes) =>
        s.Owner.PutAsJsonAsync($"/datasets/{s.Id}/images/{s.Photos[photo]}/labels", new SaveLabelsRequest(boxes, credit), Ct);

    [Fact]
    public async Task Boxes_drawn_elsewhere_are_there_for_the_annotator_and_photos_of_others_earn_nothing()
    {
        await EmptyTheQueueAsync();
        var s = await DraftAsync();
        var credit = new PhotoCreditResponse("Flickr", "Ann", new("https://example.com/1"), "CC BY 2.0", new("https://example.com/by"));
        (await SaveLabelsAsync(s, 0, null, s.Box with { X = 0.5 })).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await SaveLabelsAsync(s, 0, credit, s.Box)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        await SendAsync(s);

        (await NextAsync(Annotator, insteadOf: s.Photos[1]))!.Boxes.ShouldHaveSingleItem().ShouldBe(s.Box);
        (await SaveLabelsAsync(s, 0, null)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        await FinishAsync(s);
        (await AnnouncedAsync(s.Id)).ShouldHaveSingleItem().LabeledImageCount.ShouldBe(1);
        (await s.Owner.GetFromJsonAsync<AnnotatedImageResponse[]>($"/datasets/{s.Id}/annotations", Ct))!.Single(i => i.Id == s.Photos[0]).Credit.ShouldBe(credit);
    }

    [Fact]
    public async Task Boxes_from_elsewhere_must_fit_the_dataset()
    {
        var s = await DraftAsync();
        var foreign = await DraftAsync();

        (await CodeOf(await SaveLabelsAsync(s, 0, null, foreign.Box))).ShouldBe("UnknownLabel");
        (await CodeOf(await SaveLabelsAsync(s, 0, new PhotoCreditResponse("", "Ann", new("javascript:alert(1)"), "x", new("https://example.com"))))).ShouldBe("InvalidCredit");
        (await SaveLabelsAsync(s with { Owner = foreign.Owner }, 0, null, s.Box)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await SaveLabelsAsync(s with { Photos = foreign.Photos }, 0, null, s.Box)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Only_photos_not_seen_before_count_for_the_discount()
    {
        const ulong nearlySame = 0b111;
        var (first, second, third) = ((ulong)Random.Shared.NextInt64(), (ulong)Random.Shared.NextInt64(), (ulong)Random.Shared.NextInt64());

        var original = await SentAsync(hashes: [first, first ^ nearlySame, second]);
        await FinishAsync(original);
        var ready = (await AnnouncedAsync(original.Id)).Single();
        (ready.LabeledImageCount, ready.ImageCount).ShouldBe((2, 3), "a repeated photo still goes to the training");

        var again = await SentAsync(hashes: [first, second ^ nearlySame, third]);
        await FinishAsync(again);
        (await AnnouncedAsync(again.Id)).Single().LabeledImageCount.ShouldBe(1, "two photos were already in a checked dataset");
    }

    [Theory]
    [InlineData(true, 1)]
    [InlineData(false, 2)]
    public async Task A_photo_earns_once_even_when_its_dataset_was_deleted_meanwhile(bool wasChecked, int earned)
    {
        var (first, second) = ((ulong)Random.Shared.NextInt64(), (ulong)Random.Shared.NextInt64());
        var original = await SentAsync(hashes: [first]);
        if (wasChecked)
        {
            await FinishAsync(original);
        }

        (await original.Owner.DeleteAsync($"/datasets/{original.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var next = await SentAsync(hashes: [first, second]);
        await FinishAsync(next);
        (await AnnouncedAsync(next.Id)).Single().LabeledImageCount.ShouldBe(earned);
    }
}
