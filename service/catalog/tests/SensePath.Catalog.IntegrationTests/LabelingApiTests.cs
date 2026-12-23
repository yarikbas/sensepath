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

public sealed class LabelingApiTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private FakeLabelingTool Tool => factory.Labeling;

    private sealed record Setup(HttpClient Owner, Guid DatasetId, Guid KeysClassId, Guid[] Images);

    /// <summary>A user's dataset with a personal class "keys" and two cleaned photos.</summary>
    private async Task<Setup> DatasetWithPhotosAsync(int photos = 2, bool oneStillProcessing = false, ulong[]? hashes = null)
    {
        // Photos of different tests must not look alike: only new photos earn a discount.
        hashes ??= [.. Enumerable.Range(0, photos).Select(_ => (ulong)Random.Shared.NextInt64())];
        var owner = factory.CreateClientFor();
        var key = $"keys-{Guid.NewGuid():N}"[..20];
        var cls = (await (await owner.PostAsJsonAsync("/classes", new CreateClassRequest(key, "Ключі"), Ct)).Content.ReadFromJsonAsync<ClassResponse>(Ct))!;
        var dataset = (await (await owner.PostAsJsonAsync("/datasets", new SaveDatasetRequest("Дім", null, [cls.Id]), Ct)).Content.ReadFromJsonAsync<DatasetResponse>(Ct))!;

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var entity = await db.Datasets.SingleAsync(d => d.Id == dataset.Id, Ct);
        var ids = new List<Guid>();
        for (var i = 0; i < photos + (oneStillProcessing ? 1 : 0); i++)
        {
            var image = DatasetImage.Start(entity, "image/jpeg", $"{i}.jpg", DateTimeOffset.UtcNow);
            image.MarkUploaded(100, DateTimeOffset.UtcNow);
            if (i < photos)
            {
                image.MarkProcessed(new ProcessedPhoto($"{image.ObjectKey}.clean", "image/jpeg", 90, 640, 480, $"{image.ObjectKey}.thumb", hashes[i], 0), DateTimeOffset.UtcNow);
                ids.Add(image.Id);
            }

            db.Add(image);
        }

        await db.SaveChangesAsync(Ct);
        return new Setup(owner, dataset.Id, cls.Id, [.. ids]);
    }

    private static async Task<LabelingResponse> StartAsync(Setup s)
    {
        var response = await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling", null, Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<LabelingResponse>(Ct))!;
    }

    private static string ProjectOf(LabelingResponse labeling) => labeling.Url.Segments[2].TrimEnd('/');

    private async Task<DatasetReady> ApproveAsync(Setup s, Guid adminId)
    {
        (await factory.CreateClientFor(adminId, "admin").PostAsync($"/datasets/{s.DatasetId}/review/approve", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var row = await db.Set<OutboxMessage>().SingleAsync(m => m.Topic == "catalog.dataset-events" && m.Key == s.DatasetId.ToString(), Ct);
        return EventEnvelope.Parser.ParseFrom(row.Payload).Payload.Unpack<DatasetReady>();
    }

    /// <summary>A dataset with every photo labelled, waiting for an admin.</summary>
    private async Task<Setup> LabelledAsync(params ulong[] hashes)
    {
        var s = await DatasetWithPhotosAsync(hashes.Length, hashes: hashes);
        var project = ProjectOf(await StartAsync(s));
        var key = Tool.Projects[project].Classes.Single().Key;
        foreach (var image in s.Images)
        {
            Tool.Label(project, image, new LabelBox(key, 0.1, 0.2, 0.3, 0.4));
        }

        (await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling/submit", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        return s;
    }

    private async Task<Setup> InReviewAsync()
    {
        var s = await DatasetWithPhotosAsync();
        var project = ProjectOf(await StartAsync(s));
        var key = Tool.Projects[project].Classes.Single().Key;
        Tool.Label(project, s.Images[0], new LabelBox(key, 0.1, 0.2, 0.3, 0.4));
        Tool.Label(project, s.Images[1]);
        (await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling/submit", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        return s;
    }

    private static async Task<string> CodeOf(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct)).GetProperty("code").GetString()!;

    [Fact]
    public async Task Starting_labeling_creates_a_project_with_the_classes_and_cleaned_photos()
    {
        var s = await DatasetWithPhotosAsync();

        var labeling = await StartAsync(s);

        labeling.Done.ShouldBe(0);
        labeling.Total.ShouldBe(2);
        var project = Tool.Projects[ProjectOf(labeling)];
        project.Title.ShouldBe("Дім");
        project.Classes.Single().Name.ShouldBe("Ключі");
        project.Keys.Values.ShouldAllBe(k => k.EndsWith(".clean"));
        var dataset = await s.Owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{s.DatasetId}", Ct);
        dataset!.Status.ShouldBe("Labeling");
        (await s.Owner.GetFromJsonAsync<LabelingResponse>($"/datasets/{s.DatasetId}/labeling", Ct))!.Url.ShouldBe(labeling.Url);
    }

    private static Task<HttpResponseMessage> SaveLabelsAsync(Setup s, int photo, PhotoCreditResponse? credit, params BoxResponse[] boxes) =>
        s.Owner.PutAsJsonAsync($"/datasets/{s.DatasetId}/images/{s.Images[photo]}/labels", new SaveLabelsRequest(boxes, credit), Ct);

    private static Task<AnnotatedImageResponse[]?> AnnotatedAsync(Setup s) =>
        s.Owner.GetFromJsonAsync<AnnotatedImageResponse[]>($"/datasets/{s.DatasetId}/annotations", Ct);

    [Fact]
    public async Task Boxes_drawn_elsewhere_need_no_second_drawing()
    {
        var s = await DatasetWithPhotosAsync();
        var credit = new PhotoCreditResponse("Flickr", "Ann", new("https://example.com/1"), "CC BY 2.0", new("https://example.com/by"));
        (await SaveLabelsAsync(s, 0, null, new BoxResponse(s.KeysClassId, 0.5, 0.5, 0.1, 0.1))).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await SaveLabelsAsync(s, 0, credit, new BoxResponse(s.KeysClassId, 0.1, 0.2, 0.3, 0.4))).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var saved = (await AnnotatedAsync(s))!.Single(i => i.Id == s.Images[0]);
        saved.Boxes.ShouldHaveSingleItem().X.ShouldBe(0.1);
        saved.Credit.ShouldBe(credit);

        var labeling = await StartAsync(s);

        (labeling.Done, labeling.Total).ShouldBe((1, 2));
        var project = Tool.Projects[ProjectOf(labeling)];
        project.Labels[s.Images[0]].Boxes.ShouldBe([new LabelBox(project.Classes.Single().Key, 0.1, 0.2, 0.3, 0.4)]);
        project.Labels[s.Images[1]].Done.ShouldBeFalse("a photo without boxes may show nothing or may have been forgotten");
        (await SaveLabelsAsync(s, 0, null)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Photos_by_somebody_else_earn_no_discount()
    {
        var s = await DatasetWithPhotosAsync();
        var box = new BoxResponse(s.KeysClassId, 0.1, 0.2, 0.3, 0.4);
        (await SaveLabelsAsync(s, 0, null, box)).EnsureSuccessStatusCode();
        (await SaveLabelsAsync(s, 1, new PhotoCreditResponse("Flickr", "Ann", new("https://example.com/1"), "CC BY 2.0", new("https://example.com/by")), box)).EnsureSuccessStatusCode();
        await StartAsync(s);
        (await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling/submit", null, Ct)).EnsureSuccessStatusCode();

        var ready = await ApproveAsync(s, Guid.NewGuid());

        (ready.ImageCount, ready.LabeledImageCount).ShouldBe((2, 1));
    }

    [Fact]
    public async Task Boxes_from_elsewhere_must_fit_the_dataset()
    {
        var s = await DatasetWithPhotosAsync();
        var foreign = await DatasetWithPhotosAsync();
        var good = new BoxResponse(s.KeysClassId, 0.1, 0.1, 0.1, 0.1);

        (await CodeOf(await SaveLabelsAsync(s, 0, null, good with { ClassId = foreign.KeysClassId }))).ShouldBe("UnknownLabel");
        (await CodeOf(await SaveLabelsAsync(s, 0, null, good with { Width = 2 }))).ShouldBe("InvalidBox");
        (await CodeOf(await SaveLabelsAsync(s, 0, null, [.. Enumerable.Repeat(good, 501)]))).ShouldBe("TooManyBoxes");
        (await CodeOf(await SaveLabelsAsync(s, 0, new PhotoCreditResponse("", "Ann", new("javascript:alert(1)"), "x", new("https://example.com"))))).ShouldBe("InvalidCredit");
        (await SaveLabelsAsync(s with { Owner = foreign.Owner }, 0, null, good)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await SaveLabelsAsync(s with { Images = foreign.Images }, 0, null, good)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await AnnotatedAsync(s))!.ShouldAllBe(i => i.Boxes.Count == 0);
    }

    [Fact]
    public async Task Boxes_of_a_class_that_leaves_the_draft_go_with_it()
    {
        var s = await DatasetWithPhotosAsync();
        var cup = (await (await s.Owner.PostAsJsonAsync("/classes", new CreateClassRequest($"cup-{Guid.NewGuid():N}"[..20], "Чашка"), Ct)).Content.ReadFromJsonAsync<ClassResponse>(Ct))!;
        (await s.Owner.PutAsJsonAsync($"/datasets/{s.DatasetId}", new SaveDatasetRequest("Дім", null, [s.KeysClassId, cup.Id]), Ct)).EnsureSuccessStatusCode();
        var box = new BoxResponse(s.KeysClassId, 0.1, 0.1, 0.1, 0.1);
        (await SaveLabelsAsync(s, 0, null, box, box with { ClassId = cup.Id })).EnsureSuccessStatusCode();

        (await s.Owner.PutAsJsonAsync($"/datasets/{s.DatasetId}", new SaveDatasetRequest("Дім", null, [cup.Id]), Ct)).EnsureSuccessStatusCode();

        (await AnnotatedAsync(s))!.SelectMany(i => i.Boxes).ShouldHaveSingleItem().ClassId.ShouldBe(cup.Id);
        (await s.Owner.DeleteAsync($"/classes/{s.KeysClassId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Before_labeling_starts_there_is_nothing_to_find()
    {
        var s = await DatasetWithPhotosAsync();

        var response = await s.Owner.GetAsync($"/datasets/{s.DatasetId}/labeling", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("NotLabeling", customMessage: "a missing dataset says NotFound");
    }

    [Fact]
    public async Task Labeling_waits_until_every_photo_is_cleaned()
    {
        var s = await DatasetWithPhotosAsync(oneStillProcessing: true);

        var response = await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await CodeOf(response)).ShouldBe("PhotosProcessing");
    }

    [Fact]
    public async Task Failed_start_leaves_a_draft_and_no_project()
    {
        var s = await DatasetWithPhotosAsync();
        var before = Tool.Projects.Count;
        Tool.FailAdding = true;
        try
        {
            var response = await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling", null, Ct);

            response.StatusCode.ShouldBe(HttpStatusCode.BadGateway);
            (await CodeOf(response)).ShouldBe("LabelingUnavailable");
        }
        finally
        {
            Tool.FailAdding = false;
        }

        Tool.Projects.Count.ShouldBe(before);
        (await s.Owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{s.DatasetId}", Ct))!.Status.ShouldBe("Draft");
    }

    [Fact]
    public async Task Pressing_start_twice_makes_one_project()
    {
        var s = await DatasetWithPhotosAsync();
        var before = Tool.Projects.Count;

        var answers = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling", null, Ct)));

        answers.Count(a => a.StatusCode == HttpStatusCode.OK).ShouldBe(1);
        answers.Count(a => a.StatusCode == HttpStatusCode.Conflict).ShouldBe(4);
        Tool.Projects.Count.ShouldBe(before + 1);
        var labeling = await answers.Single(a => a.IsSuccessStatusCode).Content.ReadFromJsonAsync<LabelingResponse>(Ct);
        (await s.Owner.GetFromJsonAsync<LabelingResponse>($"/datasets/{s.DatasetId}/labeling", Ct))!.Url.ShouldBe(labeling!.Url);
    }

    [Fact]
    public async Task Submitting_before_every_photo_is_labelled_says_how_far_it_got()
    {
        var s = await DatasetWithPhotosAsync();
        var project = ProjectOf(await StartAsync(s));
        Tool.Label(project, s.Images[0]);

        var response = await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling/submit", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        var problem = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct);
        problem.GetProperty("code").GetString().ShouldBe("LabelingIncomplete");
        problem.GetProperty("done").GetInt32().ShouldBe(1);
        problem.GetProperty("total").GetInt32().ShouldBe(2);
    }

    [Fact]
    public async Task A_project_whose_tasks_were_deleted_gets_the_photos_back_instead_of_passing_as_done()
    {
        var s = await DatasetWithPhotosAsync();
        var project = ProjectOf(await StartAsync(s));
        Tool.Projects[project].Labels.Clear();

        var response = await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling/submit", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        var problem = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct);
        problem.GetProperty("code").GetString().ShouldBe("LabelingIncomplete");
        (problem.GetProperty("done").GetInt32(), problem.GetProperty("total").GetInt32()).ShouldBe((0, 2));
        Tool.Projects[project].Labels.Keys.ShouldBe(s.Images, ignoreOrder: true);
    }

    [Fact]
    public async Task A_dataset_without_a_single_box_is_not_ready_for_review()
    {
        var s = await DatasetWithPhotosAsync();
        var project = ProjectOf(await StartAsync(s));
        Array.ForEach(s.Images, i => Tool.Label(project, i));

        var response = await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling/submit", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CodeOf(response)).ShouldBe("NoBoxes");
        (await s.Owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{s.DatasetId}", Ct))!.Status.ShouldBe("Labeling");
    }

    [Fact]
    public async Task A_class_nobody_marked_on_any_photo_is_not_ready_for_review()
    {
        var s = await DatasetWithPhotosAsync();
        var spare = await s.Owner.CreateClassAsync($"spare-{Guid.NewGuid():N}"[..20], "Гаманець");
        (await s.Owner.PutAsJsonAsync($"/datasets/{s.DatasetId}", new SaveDatasetRequest("Дім", null, [s.KeysClassId, spare.Id]), Ct)).EnsureSuccessStatusCode();
        var project = ProjectOf(await StartAsync(s));
        var keys = Tool.Projects[project].Classes.Single(c => c.Key != spare.Key).Key;
        Array.ForEach(s.Images, i => Tool.Label(project, i, new LabelBox(keys, 0.1, 0.2, 0.3, 0.4)));

        var response = await s.Owner.PostAsync($"/datasets/{s.DatasetId}/labeling/submit", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        var problem = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct);
        problem.GetProperty("code").GetString().ShouldBe("ClassWithoutPhotos");
        problem.GetProperty("classes").EnumerateArray().Select(c => c.GetString()).ShouldBe(["Гаманець"]);
    }

    [Fact]
    public async Task Submitted_labels_are_copied_and_wait_for_an_admin()
    {
        var s = await InReviewAsync();

        (await s.Owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{s.DatasetId}", Ct))!.Status.ShouldBe("InReview");
        var queue = await factory.CreateClientFor(roles: "admin").GetFromJsonAsync<DatasetSummary[]>("/review", Ct);
        queue!.Select(d => d.Id).ShouldContain(s.DatasetId);
        var images = (await s.Owner.GetFromJsonAsync<AnnotatedImageResponse[]>($"/datasets/{s.DatasetId}/annotations", Ct))!;
        images.Length.ShouldBe(2);
        var box = images.Single(i => i.Id == s.Images[0]).Boxes.ShouldHaveSingleItem();
        (box.ClassId, box.X, box.Y, box.Width, box.Height).ShouldBe((s.KeysClassId, 0.1, 0.2, 0.3, 0.4));
        images.Single(i => i.Id == s.Images[1]).Boxes.ShouldBeEmpty();
        images.ShouldAllBe(i => i.Credit == null);
    }

    [Fact]
    public async Task Only_an_admin_sees_the_queue_and_decides()
    {
        var s = await InReviewAsync();

        (await s.Owner.GetAsync("/review", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await s.Owner.PostAsync($"/datasets/{s.DatasetId}/review/approve", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Approval_makes_the_dataset_ready_and_announces_it()
    {
        var s = await InReviewAsync();
        var adminId = Guid.NewGuid();
        var admin = factory.CreateClientFor(adminId, "admin");

        var response = await admin.PostAsync($"/datasets/{s.DatasetId}/review/approve", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<DatasetResponse>(Ct))!.Status.ShouldBe("Ready");
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CatalogDb>();
        var row = await db.Set<OutboxMessage>().SingleAsync(m => m.Topic == "catalog.dataset-events" && m.Key == s.DatasetId.ToString(), Ct);
        var ready = EventEnvelope.Parser.ParseFrom(row.Payload).Payload.Unpack<DatasetReady>();
        ready.Name.ShouldBe("Дім");
        ready.ImageCount.ShouldBe(2);
        ready.AnnotationCount.ShouldBe(1);
        ready.LabeledImageCount.ShouldBe(1);
        ready.ApprovedBy.ShouldBe(adminId.ToString());
        ready.Classes.ShouldHaveSingleItem().ClassId.ShouldBe(s.KeysClassId.ToString());
        ready.Bucket.ShouldBe("catalog-images");
        ready.ManifestKey.ShouldBe($"exports/{s.DatasetId}/manifest.json");
    }

    [Fact]
    public async Task Only_photos_not_seen_before_count_for_the_discount()
    {
        const ulong nearlySame = 0b111;
        var (first, second, third) = ((ulong)Random.Shared.NextInt64(), (ulong)Random.Shared.NextInt64(), (ulong)Random.Shared.NextInt64());

        var original = await ApproveAsync(await LabelledAsync(first, first ^ nearlySame, second), Guid.NewGuid());
        original.LabeledImageCount.ShouldBe(2, "the second photo repeats the first");
        original.ImageCount.ShouldBe(3, "a repeated photo still goes to the training");

        var again = await ApproveAsync(await LabelledAsync(first, second ^ nearlySame, third), Guid.NewGuid());
        again.LabeledImageCount.ShouldBe(1, "two photos were already in an approved dataset");
    }

    [Fact]
    public async Task A_photo_earns_once_even_when_its_dataset_was_deleted_meanwhile()
    {
        var (first, second) = ((ulong)Random.Shared.NextInt64(), (ulong)Random.Shared.NextInt64());
        var original = await LabelledAsync(first);
        (await ApproveAsync(original, Guid.NewGuid())).LabeledImageCount.ShouldBe(1);
        (await original.Owner.DeleteAsync($"/datasets/{original.DatasetId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await ApproveAsync(await LabelledAsync(first, second), Guid.NewGuid())).LabeledImageCount.ShouldBe(1);
    }

    [Fact]
    public async Task Photos_of_a_dataset_nobody_approved_still_earn_after_it_is_deleted()
    {
        var hash = (ulong)Random.Shared.NextInt64();
        var draft = await LabelledAsync(hash);
        (await draft.Owner.DeleteAsync($"/datasets/{draft.DatasetId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await ApproveAsync(await LabelledAsync(hash), Guid.NewGuid())).LabeledImageCount.ShouldBe(1);
    }

    [Fact]
    public async Task Approval_writes_the_manifest_a_trainer_reads()
    {
        var s = await InReviewAsync();

        (await factory.CreateClientFor(roles: "admin").PostAsync($"/datasets/{s.DatasetId}/review/approve", null, Ct)).EnsureSuccessStatusCode();

        var blobs = factory.Services.GetRequiredService<IBlobStorage>();
        using var http = new HttpClient();
        var manifest = await http.GetFromJsonAsync<System.Text.Json.JsonElement>(blobs.CreateDownloadUrl($"exports/{s.DatasetId}/manifest.json", TimeSpan.FromMinutes(1)), Ct);
        manifest.GetProperty("datasetId").GetGuid().ShouldBe(s.DatasetId);
        var cls = manifest.GetProperty("classes").EnumerateArray().ShouldHaveSingleItem();
        cls.GetProperty("name").GetString().ShouldBe("Ключі");
        var images = manifest.GetProperty("images").EnumerateArray().ToList();
        images.Count.ShouldBe(2);
        var first = images.Single(i => i.GetProperty("id").GetGuid() == s.Images[0]);
        first.GetProperty("key").GetString().ShouldEndWith(".clean");
        first.GetProperty("width").GetInt32().ShouldBe(640);
        var box = first.GetProperty("boxes").EnumerateArray().ShouldHaveSingleItem();
        box.GetProperty("label").GetString().ShouldBe(cls.GetProperty("key").GetString());
        box.GetProperty("x").GetDouble().ShouldBe(0.1);
    }

    [Fact]
    public async Task Rejection_sends_the_dataset_back_with_the_admin_note()
    {
        var s = await InReviewAsync();
        var admin = factory.CreateClientFor(roles: "admin");

        var response = await admin.PostAsJsonAsync($"/datasets/{s.DatasetId}/review/reject", new RejectRequest("Рамка не охоплює ключі"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var dataset = (await s.Owner.GetFromJsonAsync<DatasetResponse>($"/datasets/{s.DatasetId}", Ct))!;
        dataset.Status.ShouldBe("Labeling");
        dataset.ReviewNote.ShouldBe("Рамка не охоплює ключі");
        var listed = (await s.Owner.GetFromJsonAsync<DatasetPage>("/datasets?status=Labeling", Ct))!;
        listed.Items.Single(d => d.Id == s.DatasetId).Returned.ShouldBeTrue();
    }

    [Fact]
    public async Task Deleting_the_dataset_deletes_its_project()
    {
        var s = await DatasetWithPhotosAsync();
        var project = ProjectOf(await StartAsync(s));

        (await s.Owner.DeleteAsync($"/datasets/{s.DatasetId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await factory.CleanLeftoversAsync();

        Tool.Projects.ShouldNotContainKey(project);
    }

    [Fact]
    public async Task Someone_else_cannot_start_labeling()
    {
        var s = await DatasetWithPhotosAsync();

        var response = await factory.CreateClientFor().PostAsync($"/datasets/{s.DatasetId}/labeling", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}
