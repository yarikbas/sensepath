using System.Net;
using System.Net.Http.Json;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Application;
using SensePath.Training.Domain;
using SensePath.Training.Infrastructure.Persistence;

namespace SensePath.Training.IntegrationTests;

/// <summary>A training nobody works on any more must not block its dataset for ever.</summary>
public sealed class QuietJobsTests(ComputersFixture fixture) : IClassFixture<ComputersFixture>
{
    private readonly TrainingApiFactory _api = fixture.Api;
    private readonly Scenario _scenario = new(fixture.Api);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task FailQuietJobsAsync()
    {
        await using var scope = _api.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<QuietJobs>().FailAsync(Ct);
    }

    private async Task ChangeAsync(Func<TrainingDb, Task> change)
    {
        await using var scope = _api.Services.CreateAsyncScope();
        await change(scope.ServiceProvider.GetRequiredService<TrainingDb>());
    }

    private Task LastSignAsync(Guid job, TimeSpan ago) => ChangeAsync(db =>
        db.Jobs.Where(j => j.Id == job).ExecuteUpdateAsync(s => s.SetProperty(j => j.LastSignAt, DateTimeOffset.UtcNow - ago), Ct));

    private Task<InboxResult> StartedAsync(Guid job) => _scenario.DeliverAsync(
        new TrainingStarted { JobId = job.ToString(), Worker = "w", StartedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, job.ToString());

    private static async Task<JobResponse> JobAsync(HttpClient owner, Guid id) => (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{id}", Ct))!;

    [Fact]
    public async Task Training_without_a_sign_of_life_for_a_day_fails_and_the_dataset_is_free_again()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        await StartedAsync(job.Id);

        await LastSignAsync(job.Id, TimeSpan.FromHours(23));
        await FailQuietJobsAsync();
        (await JobAsync(owner, job.Id)).Status.ShouldBe("Running");

        await LastSignAsync(job.Id, TimeSpan.FromHours(25));
        await FailQuietJobsAsync();
        var failed = await JobAsync(owner, job.Id);
        failed.Status.ShouldBe("Failed");
        failed.Error.ShouldBe("NoSignOfLife");

        // A worker that wakes up later does not start it again.
        (await _scenario.OutboxAsync<TrainingCancelled>("training.job-requests", job.Id.ToString())).JobId.ShouldBe(job.Id.ToString());
        await Scenario.StartAsync(owner, dataset);
    }

    [Fact]
    public async Task Training_nobody_took_for_a_week_fails()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var (other, otherDataset) = await _scenario.ReadyDatasetAsync();
        var old = await Scenario.StartAsync(owner, dataset);
        var recent = await Scenario.StartAsync(other, otherDataset);
        await ChangeAsync(async db =>
        {
            await db.Jobs.Where(j => j.Id == old.Id).ExecuteUpdateAsync(s => s.SetProperty(j => j.CreatedAt, DateTimeOffset.UtcNow.AddDays(-8)), Ct);
            await db.Jobs.Where(j => j.Id == recent.Id).ExecuteUpdateAsync(s => s.SetProperty(j => j.CreatedAt, DateTimeOffset.UtcNow.AddDays(-6)), Ct);
        });

        await FailQuietJobsAsync();

        (await JobAsync(owner, old.Id)).Error.ShouldBe("NobodyTookIt");
        (await JobAsync(other, recent.Id)).Status.ShouldBe("Queued");
    }

    [Fact]
    public async Task Connected_computer_shows_life_by_asking_so_a_slow_epoch_is_no_problem()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(roles: "admin");
        var response = await owner.PostAsJsonAsync("/computers", new ConnectComputerRequest("Ноутбук", "OwnComputer"), Ct);
        var computer = (await response.Content.ReadFromJsonAsync<ConnectedComputerResponse>(Ct))!;
        var program = _api.CreateClientForComputer(computer.Key);
        await owner.PutAsJsonAsync("/preferences", new PreferencesRequest("OwnComputer"), Ct);
        var job = await Scenario.StartAsync(owner, dataset);
        (await program.PostAsync("/computer/jobs/next", null, Ct)).EnsureSuccessStatusCode();
        await LastSignAsync(job.Id, TimeSpan.FromHours(30));

        await FailQuietJobsAsync();
        (await JobAsync(owner, job.Id)).Status.ShouldBe("Running");

        await ChangeAsync(db => db.Computers.Where(c => c.Id == computer.Id).ExecuteUpdateAsync(s => s.SetProperty(c => c.LastSeenAt, DateTimeOffset.UtcNow.AddHours(-25)), Ct));
        await FailQuietJobsAsync();
        (await JobAsync(owner, job.Id)).Error.ShouldBe("NoSignOfLife");
    }

    [Fact]
    public async Task Blocked_computer_that_keeps_asking_does_not_keep_a_training_it_took_during_the_block()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(roles: "admin");
        var response = await owner.PostAsJsonAsync("/computers", new ConnectComputerRequest("Ноутбук", "OwnComputer"), Ct);
        var computer = (await response.Content.ReadFromJsonAsync<ConnectedComputerResponse>(Ct))!;
        var program = _api.CreateClientForComputer(computer.Key);
        await owner.PutAsJsonAsync("/preferences", new PreferencesRequest("OwnComputer"), Ct);
        var job = await Scenario.StartAsync(owner, dataset);
        (await program.PostAsync("/computer/jobs/next", null, Ct)).EnsureSuccessStatusCode();

        // The block looked for running trainings a moment before this one was taken, so it did not stop it.
        await ChangeAsync(async db =>
        {
            var ownerId = await db.Computers.Where(c => c.Id == computer.Id).Select(c => c.OwnerId).SingleAsync(Ct);
            db.Add(BlockedOwner.At(ownerId, blocked: true, DateTimeOffset.UtcNow));
            await db.SaveChangesAsync(Ct);
        });
        (await program.PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        await LastSignAsync(job.Id, TimeSpan.FromHours(25));

        await FailQuietJobsAsync();

        (await JobAsync(owner, job.Id)).Error.ShouldBe("NoSignOfLife");
    }
}
