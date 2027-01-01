using System.Net;
using System.Net.Http.Json;
using System.Text;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Application;
using SensePath.Training.Infrastructure.Persistence;

namespace SensePath.Training.IntegrationTests;

/// <summary>A deleted dataset or account leaves no trainings, models or model files behind.</summary>
public sealed class DeletionTests(ComputersFixture fixture) : IClassFixture<ComputersFixture>
{
    private readonly TrainingApiFactory _api = fixture.Api;
    private readonly Scenario _scenario = new(fixture.Api);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static Timestamp Now => Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow);

    private Task<InboxResult> DeleteDatasetAsync(Guid dataset) =>
        _scenario.DeliverAsync(new DatasetDeleted { DatasetId = dataset.ToString(), OwnerId = Guid.NewGuid().ToString(), DeletedAt = Now }, dataset.ToString());

    private Task<InboxResult> DeleteUserAsync(Guid user) =>
        _scenario.DeliverAsync(new UserDeleted { UserId = user.ToString(), DeletedAt = Now }, user.ToString());

    /// <summary>What ml-worker does: puts the files into storage, then reports.</summary>
    private Task<InboxResult> SucceedAsync(Guid job)
    {
        _api.Files.Models[$"jobs/{job}/model.onnx"] = Encoding.UTF8.GetBytes("onnx");
        _api.Files.Models[$"jobs/{job}/labels.json"] = Encoding.UTF8.GetBytes("{}");
        return _scenario.DeliverAsync(
            new TrainingSucceeded
            {
                JobId = job.ToString(),
                Metrics = new ModelMetrics { Map50 = 0.9, Map5095 = 0.6, Precision = 0.9, Recall = 0.9 },
                Evaluation = new ModelEvaluation
                {
                    Threshold = 0.5,
                    Photos = 8,
                    Classes = { new ClassQuality { Label = "uah-100", Objects = 5, Found = 5, Named = 5 }, new ClassQuality { Label = "uah-500" } },
                },
                OnnxKey = $"jobs/{job}/model.onnx",
                FinishedAt = Now,
            },
            job.ToString());
    }

    private bool HasFilesOf(Guid job) => _api.Files.Models.Keys.Any(k => k.Contains(job.ToString(), StringComparison.Ordinal));

    private async Task<Guid> PublishedModelAsync(HttpClient owner)
    {
        var model = (await owner.GetFromJsonAsync<List<ModelResponse>>("/models", Ct))![0].Id;
        (await owner.PostAsJsonAsync($"/models/{model}/share", new ShareModelRequest("Олена"), Ct)).EnsureSuccessStatusCode();
        return model;
    }

    private static async Task<string> ConnectAsync(HttpClient user, string place)
    {
        var connected = await user.PostAsJsonAsync("/computers", new ConnectComputerRequest("Комп'ютер", place), Ct);
        connected.EnsureSuccessStatusCode();
        return (await connected.Content.ReadFromJsonAsync<ConnectedComputerResponse>(Ct))!.Key;
    }

    private static async Task ShouldSeeNothingAsync(HttpClient owner)
    {
        (await owner.GetFromJsonAsync<List<DatasetResponse>>("/datasets", Ct))!.ShouldBeEmpty();
        (await owner.GetFromJsonAsync<List<JobResponse>>("/jobs", Ct))!.ShouldBeEmpty();
        (await owner.GetFromJsonAsync<List<ModelResponse>>("/models", Ct))!.ShouldBeEmpty();
    }

    [Fact]
    public async Task Deleted_dataset_takes_its_trainings_models_and_files_along()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var (other, otherDataset) = await _scenario.ReadyDatasetAsync();
        var done = await Scenario.StartAsync(owner, dataset);
        await SucceedAsync(done.Id);
        var othersJob = await Scenario.StartAsync(other, otherDataset);
        await SucceedAsync(othersJob.Id);
        var model = await PublishedModelAsync(owner);
        var running = await Scenario.StartAsync(owner, dataset);

        (await DeleteDatasetAsync(dataset)).ShouldBe(InboxResult.Handled);

        await ShouldSeeNothingAsync(owner);
        HasFilesOf(done.Id).ShouldBeFalse();
        // Devices stop offering the model, and the worker drops the training.
        (await _scenario.OutboxAsync<ModelUnpublished>("training.model-events", model.ToString())).ModelId.ShouldBe(model.ToString());
        (await _scenario.OutboxAsync<TrainingCancelled>("training.job-requests", running.Id.ToString())).JobId.ShouldBe(running.Id.ToString());

        (await other.GetFromJsonAsync<List<ModelResponse>>("/models", Ct))!.Count.ShouldBe(1);
        HasFilesOf(othersJob.Id).ShouldBeTrue();
        (await DeleteDatasetAsync(dataset)).ShouldBe(InboxResult.Handled); // told twice
    }

    [Fact]
    public async Task Model_of_a_training_that_was_deleted_meanwhile_is_thrown_away()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        await DeleteDatasetAsync(dataset);

        (await SucceedAsync(job.Id)).ShouldBe(InboxResult.Handled);

        HasFilesOf(job.Id).ShouldBeFalse();
        await ShouldSeeNothingAsync(owner);
    }

    [Fact]
    public async Task Model_file_uploaded_while_the_dataset_was_being_deleted_does_not_stay()
    {
        var user = Guid.NewGuid();
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(user, "admin");
        var key = await ConnectAsync(owner, "OwnComputer");
        (await owner.PutAsJsonAsync("/preferences", new PreferencesRequest("OwnComputer"), Ct)).EnsureSuccessStatusCode();
        var job = await Scenario.StartAsync(owner, dataset);
        using var computer = _api.CreateClientForComputer(key);
        (await computer.PostAsync("/computer/jobs/next", null, Ct)).EnsureSuccessStatusCode();
        _api.Files.WhileSaving = () => DeleteDatasetAsync(dataset); // a slow upload

        using var body = new ByteArrayContent([0x08, 0x08, 0x3A, 0x03, 0x12, 0x01, 0x67]);
        var answer = await computer.PutAsync($"/computer/jobs/{job.Id}/files/model.onnx", body, Ct);

        answer.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        HasFilesOf(job.Id).ShouldBeFalse();
    }

    [Fact]
    public async Task Nothing_is_forgotten_while_storage_is_down()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        await SucceedAsync(job.Id);

        _api.Files.IsDown = true;
        try
        {
            await Should.ThrowAsync<HttpRequestException>(() => DeleteDatasetAsync(dataset)); // an outage: the event waits
        }
        finally
        {
            _api.Files.IsDown = false;
        }

        (await owner.GetFromJsonAsync<List<ModelResponse>>("/models", Ct))!.Count.ShouldBe(1);
        await DeleteDatasetAsync(dataset);
        await ShouldSeeNothingAsync(owner);
        HasFilesOf(job.Id).ShouldBeFalse();
    }

    [Fact]
    public async Task Deleted_account_leaves_no_datasets_models_computers_or_choices()
    {
        var user = Guid.NewGuid();
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(user, "admin");
        var (_, second) = await _scenario.ReadyDatasetAsync(user, "admin");
        var done = await Scenario.StartAsync(owner, dataset);
        await SucceedAsync(done.Id);
        await Scenario.StartAsync(owner, second);
        var key = await ConnectAsync(owner, "OwnComputer");
        (await owner.PutAsJsonAsync("/preferences", new PreferencesRequest("OwnComputer"), Ct)).EnsureSuccessStatusCode();

        (await DeleteUserAsync(user)).ShouldBe(InboxResult.Handled);
        await _scenario.ReadyDatasetAsync(user, "admin"); // was on its way

        (await owner.GetAsync("/datasets", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        HasFilesOf(done.Id).ShouldBeFalse();
        using var computer = _api.CreateClientForComputer(key);
        (await computer.PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        await using var scope = _api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TrainingDb>();
        (await db.Datasets.AnyAsync(d => d.OwnerId == user, Ct)).ShouldBeFalse();
        (await db.Jobs.AnyAsync(j => j.OwnerId == user, Ct)).ShouldBeFalse();
        (await db.Models.AnyAsync(m => m.OwnerId == user, Ct)).ShouldBeFalse();
        (await db.Computers.AnyAsync(c => c.OwnerId == user, Ct)).ShouldBeFalse();
        (await db.Preferences.AnyAsync(p => p.UserId == user, Ct)).ShouldBeFalse();
    }

    [Fact]
    public async Task Training_on_the_computer_of_a_deleted_admin_fails_at_once()
    {
        var adminId = Guid.NewGuid();
        using var admin = _api.CreateClientFor(adminId, "admin");
        var key = await ConnectAsync(admin, "RemoteServer");
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        using var computer = _api.CreateClientForComputer(key);
        (await computer.PostAsync("/computer/jobs/next", null, Ct)).EnsureSuccessStatusCode();
        var (other, waitingDataset) = await _scenario.ReadyDatasetAsync();
        var waiting = await Scenario.StartAsync(other, waitingDataset);

        await DeleteUserAsync(adminId);

        await _scenario.OutboxAsync<TrainingRequested>("training.job-requests", waiting.Id.ToString());

        var failed = (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!;
        (failed.Status, failed.Error).ShouldBe(("Failed", "ComputerDisconnected"));
    }

    [Fact]
    public async Task A_block_before_any_computer_is_recorded_and_cleared_when_the_account_is_deleted()
    {
        var ownerId = Guid.NewGuid();
        // The account is blocked before it has connected any computer (its pairing/connect has not happened
        // yet). The block must still be recorded, so a computer connected afterwards is refused.
        (await _scenario.DeliverAsync(new UserBlocked { UserId = ownerId.ToString(), BlockedAt = Now }, ownerId.ToString())).ShouldBe(InboxResult.Handled);
        await using (var before = _api.Services.CreateAsyncScope())
        {
            (await before.ServiceProvider.GetRequiredService<ITrainingStore>().IsOwnerBlockedAsync(ownerId, Ct)).ShouldBeTrue();
        }

        // Deleting the account clears the block row, so nothing of the user is left behind.
        (await DeleteUserAsync(ownerId)).ShouldBe(InboxResult.Handled);

        await using var scope = _api.Services.CreateAsyncScope();
        (await scope.ServiceProvider.GetRequiredService<ITrainingStore>().IsOwnerBlockedAsync(ownerId, Ct)).ShouldBeFalse();
        (await scope.ServiceProvider.GetRequiredService<TrainingDb>().BlockedOwners.AnyAsync(b => b.UserId == ownerId, Ct)).ShouldBeFalse();
    }
}
