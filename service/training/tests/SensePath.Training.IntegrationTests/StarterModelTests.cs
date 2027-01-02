using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Google.Protobuf.WellKnownTypes;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Application;
using SensePath.Training.Infrastructure.Storage;

namespace SensePath.Training.IntegrationTests;

/// <summary>A service of its own: there is only one ready-made dataset.</summary>
public sealed class StarterFixture : IAsyncLifetime
{
    public TrainingApiFactory Api { get; } = new();

    public ValueTask InitializeAsync() => Api.InitializeAsync();

    public ValueTask DisposeAsync() => Api.DisposeAsync();
}

/// <summary>The model that comes with the release and models trained on the ready-made dataset later.</summary>
public sealed class StarterModelTests : IClassFixture<StarterFixture>, IDisposable
{
    private static readonly Guid Nobody = new("00000000-0000-4000-8000-5e45e9a70001");
    private static readonly Guid DatasetId = Guid.NewGuid();

    private readonly TrainingApiFactory _api;
    private readonly Scenario _scenario;
    private readonly string _folder = Directory.CreateTempSubdirectory("starter-model").FullName;

    public StarterModelTests(StarterFixture fixture)
    {
        _api = fixture.Api;
        _scenario = new(_api);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private async Task AnnounceStarterAsync()
    {
        var ready = new DatasetReady
        {
            DatasetId = DatasetId.ToString(),
            OwnerId = Nobody.ToString(),
            Name = "Побутові речі",
            ImageCount = 400,
            AnnotationCount = 700,
            ApprovedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Bucket = "catalog-images",
            ManifestKey = $"exports/{DatasetId}/manifest.json",
            Starter = true,
        };
        ready.Classes.Add(new DatasetClass { ClassId = Guid.NewGuid().ToString(), Key = "cup", Name = "Чашка" });
        ready.Classes.Add(new DatasetClass { ClassId = Guid.NewGuid().ToString(), Key = "keys", Name = "Ключі" });
        (await _scenario.DeliverAsync(ready, DatasetId.ToString())).ShouldBe(InboxResult.Handled);
    }

    private static readonly object Evaluation = new
    {
        threshold = 0.5,
        photos = 8,
        map75 = 0.4,
        classes = new[] { new { label = "cup", objects = 5, found = 3, named = 4, ap50 = 0.7 }, new { label = "keys", objects = 5, found = 3, named = 4, ap50 = 0.7 } },
        curve = new[] { new { threshold = 0.5, found = 6, named = 8 } },
        confusions = new[] { new { label = "cup", namedAs = "keys", count = 1 } },
    };

    /// <summary>What the background job does with the files of a release.</summary>
    private Task ImportAsync(byte[] onnx, params string[] labels) => ImportAsync(onnx, null, labels);

    private async Task ImportAsync(byte[] onnx, byte[]? blob, string[] labels, bool evaluated = false)
    {
        await File.WriteAllBytesAsync(Path.Combine(_folder, "model.onnx"), onnx, Ct);
        if (blob is not null)
        {
            await File.WriteAllBytesAsync(Path.Combine(_folder, "model.blob"), blob, Ct);
        }

        await File.WriteAllTextAsync(
            Path.Combine(_folder, "model.json"),
            JsonSerializer.Serialize(new { labels, epochs = 60, map50 = 0.7, map50To95 = 0.4, precision = 0.8, recall = 0.6, evaluation = evaluated ? Evaluation : null }),
            Ct);
        await using var scope = _api.Services.CreateAsyncScope();
        var file = new StarterModelFile(Options.Create(new StarterOptions { Path = _folder }));
        await ActivatorUtilities.CreateInstance<StarterModelImport>(scope.ServiceProvider, file).RunAsync(Ct);
    }

    private async Task<List<ModelResponse>> StarterModelsAsync(params string[] labels) =>
        [.. (await _api.CreateClientFor(roles: "admin").GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.Where(m => m.Starter && m.Labels.SequenceEqual(labels))];

    [Fact]
    public async Task Shipped_model_is_published_for_everyone_once_the_dataset_is_there()
    {
        var onnx = RandomNumberGenerator.GetBytes(50);
        var before = (await StarterModelsAsync("cup", "keys")).Count;
        await AnnounceStarterAsync();

        await ImportAsync(onnx, "cup", "keys");
        await ImportAsync(onnx, "cup", "keys");

        var models = await StarterModelsAsync("cup", "keys");
        models.Count.ShouldBe(before + 1, "the same file is added only once");
        var model = models[0];
        (model.Published, model.SharedAt is not null, model.Mine, model.DatasetName, model.Metrics.Map50).ShouldBe((true, true, false, "Побутові речі", 0.7));
        var announced = await _scenario.OutboxAsync<ModelPublished>("training.model-events", model.Id.ToString());
        (announced.Shared, announced.Starter, announced.BlobKey).ShouldBe((true, true, ""));
        _api.Files.Models[announced.OnnxKey].ShouldBe(onnx);
    }

    /// <summary>An installation that already has the model gets the compiled one as a new version.</summary>
    [Fact]
    public async Task Shipped_model_brings_the_file_for_the_camera()
    {
        var (onnx, blob) = (RandomNumberGenerator.GetBytes(50), RandomNumberGenerator.GetBytes(30));
        var before = (await StarterModelsAsync("cup", "keys")).Select(m => m.Id).ToList();
        await AnnounceStarterAsync();
        await ImportAsync(onnx, "cup", "keys");

        await ImportAsync(onnx, blob, ["cup", "keys"]);
        await ImportAsync(onnx, blob, ["cup", "keys"]);

        var added = (await StarterModelsAsync("cup", "keys")).Where(m => !before.Contains(m.Id)).OrderBy(m => m.Version).ToList();
        added.Count.ShouldBe(2);
        var announced = await _scenario.OutboxAsync<ModelPublished>("training.model-events", added[1].Id.ToString());
        _api.Files.Models[announced.OnnxKey].ShouldBe(onnx);
        _api.Files.Models[announced.BlobKey].ShouldBe(blob);
    }

    [Fact]
    public async Task Installation_that_has_the_model_already_gets_its_counts()
    {
        var onnx = RandomNumberGenerator.GetBytes(50);
        var before = (await StarterModelsAsync("cup", "keys")).Select(m => m.Id).ToList();
        await AnnounceStarterAsync();
        await ImportAsync(onnx, "cup", "keys");

        await ImportAsync(onnx, null, ["cup", "keys"], evaluated: true);
        await ImportAsync(onnx, null, ["cup", "keys"], evaluated: true);

        var model = (await StarterModelsAsync("cup", "keys")).Single(m => !before.Contains(m.Id));
        (model.Metrics.Precision, model.Metrics.Recall, model.Name).ShouldBe((0.75, 0.6, "Побутові речі"));
        var announced = await _scenario.AllOutboxAsync<ModelPublished>("training.model-events", model.Id.ToString());
        announced.Select(e => e.Evaluation?.Photos).ShouldBe([null, 8]);
    }

    /// <summary>Without it a new user cannot run the first package on the OAK-D.</summary>
    [Fact]
    public void Release_has_the_model_compiled_for_the_camera()
    {
        var service = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(service.FullName, "SensePath.Training.slnx")))
        {
            service = service.Parent!;
        }

        var file = new StarterModelFile(Options.Create(new StarterOptions { Path = Path.Combine(service.FullName, "starter") }));

        file.Model.ShouldNotBeNull().Evaluation.ShouldNotBeNull().Validate(file.Model!.Labels);
        using var blob = file.OpenBlob();
        blob.ShouldNotBeNull().Length.ShouldBeGreaterThan(1_000_000);
    }

    [Fact]
    public async Task Shipped_model_made_for_other_classes_is_not_added()
    {
        await AnnounceStarterAsync();

        await ImportAsync(RandomNumberGenerator.GetBytes(50), "cup", "wallet");

        (await StarterModelsAsync("cup", "wallet")).ShouldBeEmpty();
    }

    [Fact]
    public async Task Admin_trains_the_ready_dataset_again_and_the_new_model_is_for_everyone()
    {
        await AnnounceStarterAsync();
        var admin = _api.CreateClientFor(roles: "admin");
        (await admin.GetFromJsonAsync<DatasetResponse[]>("/datasets", Ct))!.ShouldContain(d => d.Id == DatasetId && d.Starter);
        var user = _api.CreateClientFor();
        (await user.GetFromJsonAsync<DatasetResponse[]>("/datasets", Ct))!.ShouldBeEmpty();
        (await user.PostAsJsonAsync("/jobs", new StartJobRequest(DatasetId, 5), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        var job = await Scenario.StartAsync(admin, DatasetId);
        await _scenario.DeliverAsync(
            new TrainingSucceeded
            {
                JobId = job.Id.ToString(),
                OnnxKey = $"jobs/{job.Id}/model.onnx",
                BlobKey = $"jobs/{job.Id}/model.blob",
                Metrics = new ModelMetrics { Map50 = 0.9, Map5095 = 0.6, Precision = 0.9, Recall = 0.8 },
                Evaluation = new Contracts.Training.V1.ModelEvaluation
                {
                    Threshold = 0.5,
                    Photos = 8,
                    Classes = { new ClassQuality { Label = "cup", Objects = 5, Found = 4, Named = 4 }, new ClassQuality { Label = "keys", Objects = 5, Found = 4, Named = 4 } },
                },
                FinishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            },
            job.Id.ToString());
        var modelId = (await admin.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!.ModelId;
        (await admin.PostAsync($"/models/{modelId}/publish", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

        var announced = await _scenario.OutboxAsync<ModelPublished>("training.model-events", modelId.ToString()!);
        (announced.Shared, announced.Starter).ShouldBe((true, true));
    }

    /// <summary>A copy of the ready-made dataset has photos of its own next to the shared ones, which stay where they are.</summary>
    [Fact]
    public async Task Computer_downloads_the_shared_photos_of_a_copy()
    {
        await AnnounceStarterAsync();
        var (owner, copy) = await _scenario.ReadyDatasetAsync(roles: "admin");
        var connected = await owner.PostAsJsonAsync("/computers", new ConnectComputerRequest("Ноутбук", "OwnComputer"), Ct);
        var program = _api.CreateClientForComputer((await connected.Content.ReadFromJsonAsync<ConnectedComputerResponse>(Ct))!.Key);
        await owner.PutAsJsonAsync("/preferences", new PreferencesRequest("OwnComputer"), Ct);
        await Scenario.StartAsync(owner, copy);
        var job = (await (await program.PostAsync("/computer/jobs/next", null, Ct)).Content.ReadFromJsonAsync<ComputerJobResponse>(Ct))!;
        _api.Files.Images[$"catalog-images/datasets/{DatasetId}/cup.clean"] = [1, 2];
        _api.Files.Images[$"catalog-images/exports/{copy}/manifest.json"] = System.Text.Encoding.UTF8.GetBytes(
            $$"""{"images":[{"key":"datasets/{{DatasetId}}/cup.clean"},{"key":"datasets/{{copy}}/own.clean"}]}""");
        _api.Files.Images[$"catalog-images/datasets/{copy}/own.clean"] = [3];
        _api.Files.Images[$"catalog-images/datasets/{DatasetId}/../{copy}/own.clean"] = [4];

        async Task<HttpResponseMessage> PhotoAsync(string key) =>
            await program.GetAsync($"/computer/jobs/{job.Id}/photo?key={Uri.EscapeDataString(key)}", Ct);

        (await (await PhotoAsync($"datasets/{DatasetId}/cup.clean")).Content.ReadAsByteArrayAsync(Ct)).ShouldBe([1, 2]);
        (await (await PhotoAsync($"datasets/{copy}/own.clean")).Content.ReadAsByteArrayAsync(Ct)).ShouldBe([3]);
        (await PhotoAsync($"datasets/{DatasetId}/../{copy}/own.clean")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}
