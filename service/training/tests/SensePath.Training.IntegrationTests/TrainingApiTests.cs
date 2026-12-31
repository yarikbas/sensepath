using System.Net;
using System.Net.Http.Json;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Infrastructure.Persistence;

namespace SensePath.Training.IntegrationTests;

public sealed class TrainingApiTests(TrainingApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly Scenario _scenario = new(factory);

    private static ModelMetrics Metrics() => new() { Map50 = 0.82, Map5095 = 0.51, Precision = 0.9, Recall = 0.77 };

    [Fact]
    public async Task Reviewed_dataset_appears_for_its_owner_only()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();

        var mine = await owner.GetFromJsonAsync<DatasetResponse[]>("/datasets", Ct);
        var theirs = await factory.CreateClientFor().GetFromJsonAsync<DatasetResponse[]>("/datasets", Ct);

        var d = mine!.ShouldHaveSingleItem();
        (d.Id, d.Name, d.ImageCount).ShouldBe((dataset, "Гроші", 40));
        d.Labels.ShouldBe(["uah-100", "uah-500"]);
        theirs!.ShouldBeEmpty();
    }

    [Fact]
    public async Task Starting_a_training_asks_a_worker_through_the_outbox()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();

        var job = await Scenario.StartAsync(owner, dataset, epochs: 20);

        job.Status.ShouldBe("Queued");
        job.Epochs.ShouldBe(20);
        var request = await _scenario.OutboxAsync<TrainingRequested>("training.job-requests", job.Id.ToString());
        request.DatasetId.ShouldBe(dataset.ToString());
        request.ManifestKey.ShouldBe($"exports/{dataset}/manifest.json");
        request.Bucket.ShouldBe("catalog-images");
        request.Labels.ShouldBe(["uah-100", "uah-500"]);
        request.Epochs.ShouldBe(20);
        request.ArtifactPrefix.ShouldBe($"jobs/{job.Id}/");
    }

    [Theory]
    [InlineData("POST", "/jobs", "{bad json")]
    [InlineData("POST", "/jobs", "")]
    public async Task A_body_that_cannot_be_read_gets_a_400_with_an_explanation(string method, string path, string body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Parse(method), path) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };

        var response = await factory.CreateClientFor().SendAsync(request, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType.ShouldNotBeNull().MediaType.ShouldBe("application/problem+json");
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidRequest");
    }

    [Fact]
    public async Task One_training_at_a_time_per_dataset()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        await Scenario.StartAsync(owner, dataset);

        var second = await owner.PostAsJsonAsync("/jobs", new StartJobRequest(dataset, null), Ct);

        second.StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Pressing_start_many_times_at_once_starts_one_training()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();

        var answers = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => owner.PostAsJsonAsync("/jobs", new { datasetId = dataset }, Ct)));

        answers.Count(a => a.StatusCode == HttpStatusCode.Created).ShouldBe(1);
        foreach (var refused in answers.Where(a => a.StatusCode != HttpStatusCode.Created))
        {
            refused.StatusCode.ShouldBe(HttpStatusCode.Conflict);
            (await refused.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct)).GetProperty("code").GetString().ShouldBe("AlreadyTraining");
        }

        (await owner.GetFromJsonAsync<List<JobResponse>>("/jobs", Ct))!.Count.ShouldBe(1);
    }

    [Fact]
    public async Task A_request_without_a_dataset_is_refused()
    {
        var response = await factory.CreateClientFor().PostAsJsonAsync("/jobs", new { epochs = 20 }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Someone_elses_or_unreviewed_dataset_cannot_be_trained()
    {
        var (_, dataset) = await _scenario.ReadyDatasetAsync();

        (await factory.CreateClientFor().PostAsJsonAsync("/jobs", new StartJobRequest(dataset, null), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await factory.CreateClientFor().PostAsJsonAsync("/jobs", new StartJobRequest(Guid.NewGuid(), null), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Worker_reports_become_progress_and_a_model_version()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset, epochs: 2);
        var id = job.Id.ToString();
        var now = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow);

        await _scenario.DeliverAsync(new TrainingStarted { JobId = id, Worker = "local-gtx1050", StartedAt = now }, id);
        await _scenario.DeliverAsync(new TrainingProgress { JobId = id, Epoch = 1, Epochs = 2, Loss = 2.1, Map50 = 0.4, ReportedAt = now }, id);
        var running = await owner.GetFromJsonAsync<JobResponse>($"/jobs/{id}", Ct);
        running!.Status.ShouldBe("Running");
        running.Progress.ShouldBe(0.5);
        running.History.ShouldHaveSingleItem().Map50.ShouldBe(0.4);

        await _scenario.DeliverAsync(new TrainingProgress { JobId = id, Epoch = 2, Epochs = 2, Loss = 1.5, Map50 = 0.8, ReportedAt = now }, id);
        await _scenario.DeliverAsync(new TrainingSucceeded { JobId = id, Metrics = Metrics(), OnnxKey = $"jobs/{id}/model.onnx", BlobKey = $"jobs/{id}/model.blob", FinishedAt = now }, id);

        var done = await owner.GetFromJsonAsync<JobResponse>($"/jobs/{id}", Ct);
        done!.Status.ShouldBe("Succeeded");
        done.Metrics!.Map50.ShouldBe(0.82);
        var model = (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.ShouldHaveSingleItem();
        (model.Id, model.Version, model.DatasetName, model.Published).ShouldBe((done.ModelId!.Value, 1, "Гроші", false));
        model.Labels.ShouldBe(["uah-100", "uah-500"]);
        model.Metrics.Recall.ShouldBe(0.77);
    }

    [Fact]
    public async Task Repeated_and_late_worker_events_change_nothing()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        var id = job.Id.ToString();
        var now = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow);
        var success = new TrainingSucceeded { JobId = id, Metrics = Metrics(), OnnxKey = "a.onnx", FinishedAt = now };

        await _scenario.DeliverAsync(success, id, eventId: "e-1");
        (await _scenario.DeliverAsync(success, id, eventId: "e-1")).ShouldBe(InboxResult.Duplicate);
        await _scenario.DeliverAsync(success, id); // same news under a new id: the job already ended
        await _scenario.DeliverAsync(new TrainingFailed { JobId = id, Reason = "late", FailedAt = now }, id);

        (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{id}", Ct))!.Status.ShouldBe("Succeeded");
        (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Length.ShouldBe(1);
    }

    [Fact]
    public async Task Cancelling_tells_the_worker_and_a_new_training_can_start()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);

        var response = await owner.PostAsync($"/jobs/{job.Id}/cancel", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<JobResponse>(Ct))!.Status.ShouldBe("Cancelled");
        (await _scenario.OutboxAsync<TrainingCancelled>("training.job-requests", job.Id.ToString())).JobId.ShouldBe(job.Id.ToString());
        await Scenario.StartAsync(owner, dataset);
    }

    [Fact]
    public async Task A_report_that_meets_a_cancel_does_not_revive_the_training()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TrainingDb>();
        var reported = await db.Jobs.SingleAsync(j => j.Id == job.Id, Ct);

        (await owner.PostAsync($"/jobs/{job.Id}/cancel", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        reported.Start("worker-1", DateTimeOffset.UtcNow);

        await Should.ThrowAsync<DbUpdateConcurrencyException>(() => db.SaveChangesAsync(Ct));
        (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!.Status.ShouldBe("Cancelled");
    }

    [Fact]
    public async Task Only_an_admin_sees_the_technical_reason_of_a_failure()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);

        await _scenario.DeliverAsync(new TrainingFailed { JobId = job.Id.ToString(), Reason = "Manifest not found", FailedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, job.Id.ToString());

        var failed = await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct);
        failed!.Status.ShouldBe("Failed");
        failed.Error.ShouldBeNull();
        (await owner.GetFromJsonAsync<List<JobResponse>>("/jobs", Ct))!.Single().Error.ShouldBeNull();
        (await factory.CreateClientFor(roles: "admin").GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!.Error.ShouldBe("Manifest not found");
    }

    [Fact]
    public async Task Admin_publishes_a_model_and_the_packager_hears_about_it()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        await _scenario.DeliverAsync(new TrainingSucceeded { JobId = job.Id.ToString(), Metrics = Metrics(), OnnxKey = "m.onnx", BlobKey = "m.blob", Evaluation = Evaluation(), FinishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, job.Id.ToString());
        var model = (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Single();
        var admin = factory.CreateClientFor(roles: "admin");

        (await owner.PostAsync($"/models/{model.Id}/publish", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await CodeOf(await admin.PostAsync($"/models/{model.Id}/publish", null, Ct))).ShouldBe("NotShared");
        await owner.PostAsJsonAsync($"/models/{model.Id}/share", new ShareModelRequest("Олена"), Ct);
        var announced = await _scenario.OutboxAsync<ModelPublished>("training.model-events", model.Id.ToString());
        (announced.Version, announced.BlobKey, announced.Metrics.Map50).ShouldBe((1, "m.blob", 0.82));
        announced.Labels.ShouldBe(["uah-100", "uah-500"]);

        (await owner.PostAsJsonAsync($"/models/{model.Id}/unpublish", new TakeDownRequest("Ні"), Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await admin.PostAsJsonAsync($"/models/{model.Id}/unpublish", new TakeDownRequest(""), Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var unpublished = await admin.PostAsJsonAsync($"/models/{model.Id}/unpublish", new TakeDownRequest("Плутає купюри"), Ct);
        (await unpublished.Content.ReadFromJsonAsync<ModelResponse>(Ct))!.Published.ShouldBeFalse();
        (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Single().TakenDownReason.ShouldBe("Плутає купюри");
        (await (await owner.PostAsJsonAsync($"/models/{model.Id}/share", new ShareModelRequest("Олена"), Ct)).Content.ReadAsStringAsync(Ct)).ShouldContain("TakenDown");
        var journal = (await admin.GetFromJsonAsync<SensePath.ServiceDefaults.AdminActionResponse[]>("/admin/journal", Ct))!;
        var last = journal[0];
        (last.Kind, last.Subject, last.Details).ShouldBe(("modelTakenDown", model.Name, "Плутає купюри"));
        (await _scenario.OutboxAsync<ModelUnpublished>("training.model-events", model.Id.ToString())).ModelId.ShouldBe(model.Id.ToString());

        var published = await admin.PostAsync($"/models/{model.Id}/publish", null, Ct);
        (await published.Content.ReadFromJsonAsync<ModelResponse>(Ct))!.Published.ShouldBeTrue();
        (await admin.GetFromJsonAsync<SensePath.ServiceDefaults.AdminActionResponse[]>("/admin/journal", Ct))![0].Kind.ShouldBe("modelPublished");
        (await _scenario.AllOutboxAsync<ModelPublished>("training.model-events", model.Id.ToString())).Count.ShouldBe(2);
    }

    [Fact]
    public async Task A_model_withdrawn_by_its_owner_is_only_freed_by_the_admin()
    {
        var (owner, model) = await TrainedAsync(evaluation: Evaluation());
        await owner.PostAsJsonAsync($"/models/{model.Id}/share", new ShareModelRequest("Олена"), Ct);
        var admin = factory.CreateClientFor(roles: "admin");
        await admin.PostAsJsonAsync($"/models/{model.Id}/unpublish", new TakeDownRequest("Плутає купюри"), Ct);
        (await owner.PostAsync($"/models/{model.Id}/unshare", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

        var freed = (await (await admin.PostAsync($"/models/{model.Id}/publish", null, Ct)).Content.ReadFromJsonAsync<ModelResponse>(Ct))!;

        (freed.Published, freed.TakenDownReason).ShouldBe((false, null));
        (await _scenario.AllOutboxAsync<ModelPublished>("training.model-events", model.Id.ToString())).Count.ShouldBe(1);
    }

    [Theory]
    [InlineData(1.5)]
    [InlineData(double.NaN)]
    [InlineData(null)]
    public async Task A_result_that_cannot_be_true_ends_the_training_as_failed(double? map50)
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        var metrics = map50 is { } value ? new ModelMetrics { Map50 = value } : null;

        var result = await _scenario.DeliverAsync(new TrainingSucceeded { JobId = job.Id.ToString(), Metrics = metrics, OnnxKey = "m.onnx", FinishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, job.Id.ToString());

        result.ShouldBe(InboxResult.Handled);
        var failed = (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!;
        (failed.Status, failed.Error).ShouldBe(("Failed", "InvalidResult"));
        (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.ShouldBeEmpty();
    }

    [Fact]
    public async Task The_owner_releases_a_good_model_for_everyone_without_an_admin()
    {
        var (owner, model) = await TrainedAsync(evaluation: Evaluation(found: 4));
        (model.Mine, model.SharedAt, model.Published, model.GoodEnough).ShouldBe((true, null, false, true));
        var admin = factory.CreateClientFor(roles: "admin");
        (await admin.PostAsJsonAsync($"/models/{model.Id}/share", new ShareModelRequest("Адмін"), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        var before = DateTimeOffset.UtcNow.AddSeconds(-1);
        var shared = await (await owner.PostAsJsonAsync($"/models/{model.Id}/share", new ShareModelRequest("Олена"), Ct)).Content.ReadFromJsonAsync<ModelResponse>(Ct);

        shared!.SharedAt!.Value.ShouldBeGreaterThan(before);
        shared.Published.ShouldBeTrue();
        (await _scenario.AllOutboxAsync<ModelPublished>("training.model-events", model.Id.ToString())).Select(e => (e.Shared, e.Author)).ShouldBe([(true, "Олена")]);

        var withdrawn = await (await owner.PostAsync($"/models/{model.Id}/unshare", null, Ct)).Content.ReadFromJsonAsync<ModelResponse>(Ct);
        (withdrawn!.SharedAt, withdrawn.Published).ShouldBe((null, false));
        (await _scenario.OutboxAsync<ModelUnpublished>("training.model-events", model.Id.ToString())).ModelId.ShouldBe(model.Id.ToString());
    }

    [Fact]
    public async Task A_model_that_is_often_wrong_or_was_never_checked_is_not_released()
    {
        var (owner, weak) = await TrainedAsync(evaluation: Evaluation(found: 2));
        var (other, unchecked_) = await TrainedAsync();
        (weak.GoodEnough, unchecked_.GoodEnough).ShouldBe((false, false));

        (await CodeOf(await owner.PostAsJsonAsync($"/models/{weak.Id}/share", new ShareModelRequest("Олена"), Ct))).ShouldBe("QualityTooLow");
        (await CodeOf(await other.PostAsJsonAsync($"/models/{unchecked_.Id}/share", new ShareModelRequest("Олена"), Ct))).ShouldBe("QualityTooLow");

        (await _scenario.AllOutboxAsync<ModelPublished>("training.model-events", weak.Id.ToString())).ShouldBeEmpty();
    }

    private static ModelEvaluation Evaluation(int found = 3) => new()
    {
        Threshold = 0.5,
        Photos = 8,
        Map75 = 0.4,
        Classes =
        {
            new ClassQuality { Label = "uah-100", Objects = 4, Found = found, Named = 4, Ap50 = 0.8 },
            new ClassQuality { Label = "uah-500", Objects = 2, Found = 0, Named = 0 },
        },
        Curve = { new ThresholdPoint { Threshold = 0.3, Found = 3, Named = 5 }, new ThresholdPoint { Threshold = 0.5, Found = 3, Named = 4 } },
        Confusions = { new Confusion { Label = "uah-500", NamedAs = "uah-100", Count = 1 } },
    };

    private async Task<(HttpClient Owner, ModelResponse Model)> TrainedAsync(StartJobRequest? request = null, ModelEvaluation? evaluation = null)
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var started = await owner.PostAsJsonAsync("/jobs", (request ?? new StartJobRequest(dataset)) with { DatasetId = dataset }, Ct);
        var job = (await started.Content.ReadFromJsonAsync<JobResponse>(Ct))!;
        await _scenario.DeliverAsync(
            new TrainingSucceeded { JobId = job.Id.ToString(), Metrics = Metrics(), Evaluation = evaluation, OnnxKey = "m.onnx", FinishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) },
            job.Id.ToString());
        return (owner, (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Single());
    }

    private static async Task<string?> CodeOf(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct)).GetProperty("code").GetString();

    [Fact]
    public async Task Maker_names_the_model_and_says_what_it_is_for()
    {
        var (owner, model) = await TrainedAsync(new StartJobRequest(default, 5, "Надворі", "Yard"));
        (model.Name, model.Purpose, model.Author).ShouldBe(("Надворі", "Yard", null));
        (await owner.GetFromJsonAsync<JobResponse[]>("/jobs", Ct))!.Single().ModelName.ShouldBe("Надворі");

        var renamed = await owner.PutAsJsonAsync($"/models/{model.Id}", new RenameModelRequest("Кухня бабусі", "Kitchen"), Ct);

        var after = (await renamed.Content.ReadFromJsonAsync<ModelResponse>(Ct))!;
        (after.Name, after.Purpose).ShouldBe(("Кухня бабусі", "Kitchen"));
        (await CodeOf(await owner.PutAsJsonAsync($"/models/{model.Id}", new RenameModelRequest(" ", "Kitchen"), Ct))).ShouldBe("InvalidModelName");
        (await CodeOf(await owner.PutAsJsonAsync($"/models/{model.Id}", new RenameModelRequest("Х", "7"), Ct))).ShouldBe("UnknownPurpose");
        (await factory.CreateClientFor(roles: "admin").PutAsJsonAsync($"/models/{model.Id}", new RenameModelRequest("Чужа"), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Counts_behind_the_metrics_are_shown_to_the_maker_and_announced()
    {
        var (owner, model) = await TrainedAsync(evaluation: Evaluation());

        var details = (await owner.GetFromJsonAsync<System.Text.Json.JsonElement>($"/models/{model.Id}", Ct));
        var evaluation = details.GetProperty("evaluation");
        evaluation.GetProperty("photos").GetInt32().ShouldBe(8);
        evaluation.GetProperty("classes")[0].GetProperty("f1").GetDouble().ShouldBe(0.75);
        evaluation.GetProperty("confusions")[0].GetProperty("namedAs").GetString().ShouldBe("uah-100");
        details.GetProperty("model").GetProperty("metrics").GetProperty("recall").GetDouble().ShouldBe(0.5);
        (await factory.CreateClientFor().GetAsync($"/models/{model.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        await owner.PostAsJsonAsync($"/models/{model.Id}/share", new ShareModelRequest("Олена"), Ct);
        (await _scenario.OutboxAsync<ModelPublished>("training.model-events", model.Id.ToString())).Evaluation.ShouldBe(Evaluation());
    }

    [Fact]
    public async Task Name_of_the_maker_leaves_the_service_only_while_the_model_is_released()
    {
        var (owner, model) = await TrainedAsync(evaluation: Evaluation(found: 4));
        var admin = factory.CreateClientFor(roles: "admin");
        (await CodeOf(await owner.PostAsync($"/models/{model.Id}/share", null, Ct))).ShouldBe("AuthorRequired");

        await owner.PostAsJsonAsync($"/models/{model.Id}/share", new ShareModelRequest("Олена"), Ct);
        (await admin.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Single(m => m.Id == model.Id).Author.ShouldBe("Олена");
        await owner.PutAsJsonAsync($"/models/{model.Id}", new RenameModelRequest("Для магазину", "Shop"), Ct);
        await owner.PostAsync($"/models/{model.Id}/unshare", null, Ct);

        (await admin.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.ShouldNotContain(m => m.Id == model.Id, "a model nobody else has is its owner's business");
        (await admin.GetAsync($"/models/{model.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Single().Author.ShouldBe("Олена");
        (await _scenario.AllOutboxAsync<ModelPublished>("training.model-events", model.Id.ToString())).Select(e => (e.Name, e.Purpose, e.Author))
            .ShouldBe([("Гроші", "General", "Олена"), ("Для магазину", "Shop", "Олена")]);
    }

    [Fact]
    public async Task Two_changes_of_a_model_at_once_do_not_mix()
    {
        var (owner, model) = await TrainedAsync(evaluation: Evaluation(found: 4));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TrainingDb>();
        var late = await db.Models.SingleAsync(m => m.Id == model.Id, Ct);

        await owner.PostAsJsonAsync($"/models/{model.Id}/share", new ShareModelRequest("Олена"), Ct);
        late.Rename("Інша", Domain.ModelPurpose.Yard);

        await Should.ThrowAsync<DbUpdateConcurrencyException>(() => db.SaveChangesAsync(Ct));
    }

    [Fact]
    public async Task Admin_sees_every_training()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);

        var all = await factory.CreateClientFor(roles: "admin").GetFromJsonAsync<JobResponse[]>("/jobs", Ct);
        var stranger = await factory.CreateClientFor().GetFromJsonAsync<JobResponse[]>("/jobs", Ct);

        all!.Select(j => j.Id).ShouldContain(job.Id);
        stranger!.ShouldBeEmpty();
        (await factory.CreateClientFor().GetAsync($"/jobs/{job.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task An_admin_trains_without_a_subscription()
    {
        var adminId = Guid.NewGuid();
        var (_, dataset) = await _scenario.ReadyDatasetAsync();
        factory.Entitlements.Expire(adminId);

        var response = await factory.CreateClientFor(adminId, "admin").PostAsJsonAsync("/jobs", new StartJobRequest(dataset, 10), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    [Fact]
    public async Task Without_a_subscription_a_training_cannot_start()
    {
        var ownerId = Guid.NewGuid();
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(ownerId);
        factory.Entitlements.Expire(ownerId);

        var response = await owner.PostAsJsonAsync("/jobs", new StartJobRequest(dataset, 10), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);
        (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct)).GetProperty("code").GetString().ShouldBe("SubscriptionRequired");
    }
}
