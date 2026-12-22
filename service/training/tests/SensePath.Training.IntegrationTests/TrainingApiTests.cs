using System.Net;
using System.Net.Http.Json;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Infrastructure.Persistence;

namespace SensePath.Training.IntegrationTests;

public sealed class TrainingApiTests(TrainingApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<InboxResult> DeliverAsync(IMessage payload, string aggregateId, string? eventId = null)
    {
        var envelope = new EventEnvelope
        {
            EventId = eventId ?? Guid.NewGuid().ToString(),
            EventType = payload.Descriptor.FullName,
            AggregateId = aggregateId,
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(payload),
        }.ToByteArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var processor = new InboxProcessor<TrainingDb>(
            scope.ServiceProvider.GetRequiredService<TrainingDb>(),
            scope.ServiceProvider,
            scope.ServiceProvider.GetRequiredService<EventHandlerRegistry>(),
            "training",
            TimeProvider.System);
        return await processor.ProcessAsync(envelope, Ct);
    }

    /// <summary>What catalog announces when an admin approves a dataset.</summary>
    private async Task<(HttpClient Owner, Guid DatasetId)> ReadyDatasetAsync(Guid? ownerId = null)
    {
        var owner = ownerId ?? Guid.NewGuid();
        var dataset = Guid.NewGuid();
        var ready = new DatasetReady
        {
            DatasetId = dataset.ToString(),
            OwnerId = owner.ToString(),
            Name = "Гроші",
            ImageCount = 40,
            AnnotationCount = 90,
            ApprovedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Bucket = "catalog-images",
            ManifestKey = $"exports/{dataset}/manifest.json",
        };
        ready.Classes.Add(new DatasetClass { ClassId = Guid.NewGuid().ToString(), Key = "uah-100", Name = "100 гривень" });
        ready.Classes.Add(new DatasetClass { ClassId = Guid.NewGuid().ToString(), Key = "uah-500", Name = "500 гривень" });
        (await DeliverAsync(ready, dataset.ToString())).ShouldBe(InboxResult.Handled);
        return (factory.CreateClientFor(owner), dataset);
    }

    private static async Task<JobResponse> StartAsync(HttpClient owner, Guid dataset, int? epochs = 20)
    {
        var response = await owner.PostAsJsonAsync("/jobs", new StartJobRequest(dataset, epochs), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<JobResponse>(Ct))!;
    }

    private async Task<T> OutboxAsync<T>(string topic, string key)
        where T : IMessage<T>, new()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TrainingDb>();
        var rows = await db.Set<OutboxMessage>().Where(m => m.Topic == topic && m.Key == key).OrderBy(m => m.OccurredAt).ToListAsync(Ct);
        return rows.Select(r => EventEnvelope.Parser.ParseFrom(r.Payload).Payload)
            .Where(p => p.Is(new T().Descriptor))
            .Select(p => p.Unpack<T>())
            .Last();
    }

    private static ModelMetrics Metrics() => new() { Map50 = 0.82, Map5095 = 0.51, Precision = 0.9, Recall = 0.77 };

    [Fact]
    public async Task Reviewed_dataset_appears_for_its_owner_only()
    {
        var (owner, dataset) = await ReadyDatasetAsync();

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
        var (owner, dataset) = await ReadyDatasetAsync();

        var job = await StartAsync(owner, dataset, epochs: 20);

        job.Status.ShouldBe("Queued");
        job.Epochs.ShouldBe(20);
        var request = await OutboxAsync<TrainingRequested>("training.job-requests", job.Id.ToString());
        request.DatasetId.ShouldBe(dataset.ToString());
        request.ManifestKey.ShouldBe($"exports/{dataset}/manifest.json");
        request.Bucket.ShouldBe("catalog-images");
        request.Labels.ShouldBe(["uah-100", "uah-500"]);
        request.Epochs.ShouldBe(20);
        request.ArtifactPrefix.ShouldBe($"jobs/{job.Id}/");
    }

    [Fact]
    public async Task One_training_at_a_time_per_dataset()
    {
        var (owner, dataset) = await ReadyDatasetAsync();
        await StartAsync(owner, dataset);

        var second = await owner.PostAsJsonAsync("/jobs", new StartJobRequest(dataset, null), Ct);

        second.StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Someone_elses_or_unreviewed_dataset_cannot_be_trained()
    {
        var (_, dataset) = await ReadyDatasetAsync();

        (await factory.CreateClientFor().PostAsJsonAsync("/jobs", new StartJobRequest(dataset, null), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await factory.CreateClientFor().PostAsJsonAsync("/jobs", new StartJobRequest(Guid.NewGuid(), null), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Worker_reports_become_progress_and_a_model_version()
    {
        var (owner, dataset) = await ReadyDatasetAsync();
        var job = await StartAsync(owner, dataset, epochs: 2);
        var id = job.Id.ToString();
        var now = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow);

        await DeliverAsync(new TrainingStarted { JobId = id, Worker = "local-gtx1050", StartedAt = now }, id);
        await DeliverAsync(new TrainingProgress { JobId = id, Epoch = 1, Epochs = 2, Loss = 2.1, Map50 = 0.4, ReportedAt = now }, id);
        var running = await owner.GetFromJsonAsync<JobResponse>($"/jobs/{id}", Ct);
        running!.Status.ShouldBe("Running");
        running.Progress.ShouldBe(0.5);
        running.History.ShouldHaveSingleItem().Map50.ShouldBe(0.4);

        await DeliverAsync(new TrainingProgress { JobId = id, Epoch = 2, Epochs = 2, Loss = 1.5, Map50 = 0.8, ReportedAt = now }, id);
        await DeliverAsync(new TrainingSucceeded { JobId = id, Metrics = Metrics(), OnnxKey = $"jobs/{id}/model.onnx", BlobKey = $"jobs/{id}/model.blob", FinishedAt = now }, id);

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
        var (owner, dataset) = await ReadyDatasetAsync();
        var job = await StartAsync(owner, dataset);
        var id = job.Id.ToString();
        var now = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow);
        var success = new TrainingSucceeded { JobId = id, Metrics = Metrics(), OnnxKey = "a.onnx", FinishedAt = now };

        await DeliverAsync(success, id, eventId: "e-1");
        (await DeliverAsync(success, id, eventId: "e-1")).ShouldBe(InboxResult.Duplicate);
        await DeliverAsync(success, id); // same news under a new id: the job already ended
        await DeliverAsync(new TrainingFailed { JobId = id, Reason = "late", FailedAt = now }, id);

        (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{id}", Ct))!.Status.ShouldBe("Succeeded");
        (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Length.ShouldBe(1);
    }

    [Fact]
    public async Task Cancelling_tells_the_worker_and_a_new_training_can_start()
    {
        var (owner, dataset) = await ReadyDatasetAsync();
        var job = await StartAsync(owner, dataset);

        var response = await owner.PostAsync($"/jobs/{job.Id}/cancel", null, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<JobResponse>(Ct))!.Status.ShouldBe("Cancelled");
        (await OutboxAsync<TrainingCancelled>("training.job-requests", job.Id.ToString())).JobId.ShouldBe(job.Id.ToString());
        await StartAsync(owner, dataset);
    }

    [Fact]
    public async Task Failed_training_shows_the_reason()
    {
        var (owner, dataset) = await ReadyDatasetAsync();
        var job = await StartAsync(owner, dataset);

        await DeliverAsync(new TrainingFailed { JobId = job.Id.ToString(), Reason = "Manifest not found", FailedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, job.Id.ToString());

        var failed = await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct);
        failed!.Status.ShouldBe("Failed");
        failed.Error.ShouldBe("Manifest not found");
    }

    [Fact]
    public async Task Admin_publishes_a_model_and_the_packager_hears_about_it()
    {
        var (owner, dataset) = await ReadyDatasetAsync();
        var job = await StartAsync(owner, dataset);
        await DeliverAsync(new TrainingSucceeded { JobId = job.Id.ToString(), Metrics = Metrics(), OnnxKey = "m.onnx", BlobKey = "m.blob", FinishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, job.Id.ToString());
        var model = (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Single();
        var admin = factory.CreateClientFor(roles: "admin");

        (await owner.PostAsync($"/models/{model.Id}/publish", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        var published = await admin.PostAsync($"/models/{model.Id}/publish", null, Ct);

        (await published.Content.ReadFromJsonAsync<ModelResponse>(Ct))!.Published.ShouldBeTrue();
        var announced = await OutboxAsync<ModelPublished>("training.model-events", model.Id.ToString());
        (announced.Version, announced.BlobKey, announced.Metrics.Map50).ShouldBe((1, "m.blob", 0.82));
        announced.Labels.ShouldBe(["uah-100", "uah-500"]);

        var unpublished = await admin.PostAsync($"/models/{model.Id}/unpublish", null, Ct);
        (await unpublished.Content.ReadFromJsonAsync<ModelResponse>(Ct))!.Published.ShouldBeFalse();
        (await OutboxAsync<ModelUnpublished>("training.model-events", model.Id.ToString())).ModelId.ShouldBe(model.Id.ToString());
    }

    [Fact]
    public async Task Admin_sees_every_training()
    {
        var (owner, dataset) = await ReadyDatasetAsync();
        var job = await StartAsync(owner, dataset);

        var all = await factory.CreateClientFor(roles: "admin").GetFromJsonAsync<JobResponse[]>("/jobs", Ct);
        var stranger = await factory.CreateClientFor().GetFromJsonAsync<JobResponse[]>("/jobs", Ct);

        all!.Select(j => j.Id).ShouldContain(job.Id);
        stranger!.ShouldBeEmpty();
        (await factory.CreateClientFor().GetAsync($"/jobs/{job.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Without_a_subscription_a_training_cannot_start()
    {
        var ownerId = Guid.NewGuid();
        var (owner, dataset) = await ReadyDatasetAsync(ownerId);
        factory.Entitlements.Expire(ownerId);

        var response = await owner.PostAsJsonAsync("/jobs", new StartJobRequest(dataset, 10), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);
        (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(Ct)).GetProperty("code").GetString().ShouldBe("SubscriptionRequired");
    }
}
