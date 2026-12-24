using System.Net;
using System.Net.Http.Json;
using Google.Protobuf.WellKnownTypes;
using SensePath.Contracts.Training.V1;
using SensePath.Training.Api.Endpoints;

namespace SensePath.Training.IntegrationTests;

/// <summary>How many models wait for an admin. It counts everyone's models, so it has a service of its own.</summary>
public sealed class WaitingModelsTests(ComputersFixture fixture) : IClassFixture<ComputersFixture>
{
    private readonly TrainingApiFactory _api = fixture.Api;
    private readonly Scenario _scenario = new(fixture.Api);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<Guid> TrainAsync(HttpClient owner, Guid dataset)
    {
        var job = await Scenario.StartAsync(owner, dataset);
        await _scenario.DeliverAsync(
            new TrainingSucceeded
            {
                JobId = job.Id.ToString(),
                Metrics = new ModelMetrics { Map50 = 0.9, Map5095 = 0.6, Precision = 0.9, Recall = 0.9 },
                OnnxKey = "m.onnx",
                FinishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            },
            job.Id.ToString());
        return (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!.ModelId!.Value;
    }

    [Fact]
    public async Task Admin_hears_how_many_datasets_have_a_newest_model_that_is_not_published()
    {
        using var admin = _api.CreateClientFor(roles: "admin");
        async Task<int> WaitingAsync() => (await admin.GetFromJsonAsync<WaitingModelsResponse>("/models/waiting", Ct))!.Count;
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var (other, another) = await _scenario.ReadyDatasetAsync();
        (await WaitingAsync()).ShouldBe(0);

        await TrainAsync(owner, dataset);
        var second = await TrainAsync(owner, dataset);
        await TrainAsync(other, another);
        (await WaitingAsync()).ShouldBe(2);

        // The first version is history now, nobody needs it published.
        (await admin.PostAsync($"/models/{second}/publish", null, Ct)).EnsureSuccessStatusCode();
        (await WaitingAsync()).ShouldBe(1);

        (await owner.GetAsync("/models/waiting", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }
}
