using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Google.Protobuf.WellKnownTypes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Identity.V1;
using SensePath.Messaging;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Domain;
using SensePath.Training.Infrastructure.Persistence;

namespace SensePath.Training.IntegrationTests;

/// <summary>A service of its own: connecting a server computer changes where everyone's jobs go.</summary>
public sealed class ComputersFixture : IAsyncLifetime
{
    public TrainingApiFactory Api { get; } = new();

    public ValueTask InitializeAsync() => Api.InitializeAsync();

    public ValueTask DisposeAsync() => Api.DisposeAsync();
}

/// <summary>Training on connected computers: the owner's laptop or the shared server (the GPU PC).</summary>
public sealed class ComputersApiTests(ComputersFixture fixture) : IClassFixture<ComputersFixture>
{
    private readonly TrainingApiFactory _api = fixture.Api;
    private readonly Scenario _scenario = new(fixture.Api);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<string?> CodeOf(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("code").GetString();

    private async Task<(HttpClient Program, ConnectedComputerResponse Computer)> ConnectAsync(HttpClient user, string place = "OwnComputer")
    {
        var response = await user.PostAsJsonAsync("/computers", new ConnectComputerRequest("Ноутбук", place), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var computer = (await response.Content.ReadFromJsonAsync<ConnectedComputerResponse>(Ct))!;
        return (_api.CreateClientForComputer(computer.Key), computer);
    }

    private static async Task ChooseAsync(HttpClient user, string place) =>
        (await user.PutAsJsonAsync("/preferences", new PreferencesRequest(place), Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

    private static async Task<ComputerJobResponse?> NextAsync(HttpClient program)
    {
        var response = await program.PostAsync("/computer/jobs/next", null, Ct);
        return response.StatusCode == HttpStatusCode.NoContent ? null : await response.Content.ReadFromJsonAsync<ComputerJobResponse>(Ct);
    }

    /// <summary>A job the user started with "this computer" chosen, already taken by their laptop.</summary>
    private async Task<(HttpClient Owner, HttpClient Program, ConnectedComputerResponse Computer, Guid Dataset, ComputerJobResponse Job)> RunningOnLaptopAsync()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(roles: "admin");
        var (program, computer) = await ConnectAsync(owner);
        await ChooseAsync(owner, "OwnComputer");
        await Scenario.StartAsync(owner, dataset, epochs: 2);
        return (owner, program, computer, dataset, (await NextAsync(program))!);
    }

    [Fact]
    public async Task A_blocked_owners_computer_is_refused_until_the_block_is_lifted()
    {
        var ownerId = Guid.NewGuid();
        var (program, _) = await ConnectAsync(_api.CreateClientFor(ownerId, "admin"));
        var blockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow);
        var staleUnblock = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow.AddMinutes(-5));
        var freshUnblock = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow.AddMinutes(5));
        (await program.PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        // The key is still valid, so a block is 403 (temporary), not 401 (reconnect): the computer waits and retries.
        (await _scenario.DeliverAsync(new UserBlocked { UserId = ownerId.ToString(), BlockedAt = blockedAt }, ownerId.ToString())).ShouldBe(InboxResult.Handled);
        (await program.PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);

        // An unblock that predates the block (events can arrive out of order) must not lift it.
        (await _scenario.DeliverAsync(new UserUnblocked { UserId = ownerId.ToString(), UnblockedAt = staleUnblock }, ownerId.ToString())).ShouldBe(InboxResult.Handled);
        (await program.PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);

        (await _scenario.DeliverAsync(new UserUnblocked { UserId = ownerId.ToString(), UnblockedAt = freshUnblock }, ownerId.ToString())).ShouldBe(InboxResult.Handled);
        (await program.PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Training_runs_on_the_remote_server_until_the_user_chooses_otherwise()
    {
        var user = _api.CreateClientFor(roles: "admin");

        (await user.GetFromJsonAsync<PreferencesResponse>("/preferences", Ct))!.Place.ShouldBe("RemoteServer");
        await ChooseAsync(user, "OwnComputer");

        (await user.GetFromJsonAsync<PreferencesResponse>("/preferences", Ct))!.Place.ShouldBe("OwnComputer");
        (await _api.CreateClientFor(roles: "admin").GetFromJsonAsync<PreferencesResponse>("/preferences", Ct))!.Place.ShouldBe("RemoteServer");
        (await user.PutAsJsonAsync("/preferences", new PreferencesRequest("Moon"), Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await user.PutAsJsonAsync("/preferences", new PreferencesRequest("7"), Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task People_without_the_admin_role_never_see_which_computer_trains_their_model()
    {
        var admin = _api.CreateClientFor(roles: "admin");
        var (server, computer) = await ConnectAsync(admin, "RemoteServer");
        try
        {
            var (owner, dataset) = await _scenario.ReadyDatasetAsync();
            var started = await Scenario.StartAsync(owner, dataset);
            (await NextAsync(server))!.Id.ShouldBe(started.Id);

            var seen = (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{started.Id}", Ct))!;
            (seen.Status, seen.Worker, seen.Place).ShouldBe(("Running", null, "RemoteServer"));
            (await admin.GetFromJsonAsync<JobResponse>($"/jobs/{started.Id}", Ct))!.Worker.ShouldBe("Ноутбук");
        }
        finally
        {
            (await admin.DeleteAsync($"/computers/{computer.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        }
    }

    [Fact]
    public async Task Own_computer_must_be_connected_before_training_on_it()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(roles: "admin");
        await ChooseAsync(owner, "OwnComputer");

        var response = await owner.PostAsJsonAsync("/jobs", new StartJobRequest(dataset, 10), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CodeOf(response)).ShouldBe("NoComputer");
    }

    [Fact]
    public async Task Own_computer_takes_only_its_owners_jobs()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(roles: "admin");
        var (program, _) = await ConnectAsync(owner);
        var (strangersProgram, _) = await ConnectAsync(_api.CreateClientFor(roles: "admin"));
        await ChooseAsync(owner, "OwnComputer");
        var started = await Scenario.StartAsync(owner, dataset, epochs: 5);
        started.Place.ShouldBe("OwnComputer");

        (await NextAsync(strangersProgram)).ShouldBeNull();
        var job = (await NextAsync(program))!;

        (job.Id, job.DatasetId, job.Epochs).ShouldBe((started.Id, dataset, 5));
        job.Labels.ShouldBe(["uah-100", "uah-500"]);
        var running = (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!;
        (running.Status, running.Worker).ShouldBe(("Running", "Ноутбук"));
        (await strangersProgram.GetAsync($"/computer/jobs/{job.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await strangersProgram.GetAsync($"/computer/jobs/{job.Id}/manifest", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Computer_downloads_only_the_photos_of_its_dataset()
    {
        var (_, program, _, dataset, job) = await RunningOnLaptopAsync();
        var (other, published) = (Guid.NewGuid(), Guid.NewGuid());
        var manifest = $$"""{"images":[{"key":"datasets/{{dataset}}/a.clean"},{"key":"datasets/{{published}}/c.clean"},{"key":"datasets/{{published}}/gone.clean"}]}""";
        _api.Files.Images[$"catalog-images/exports/{dataset}/manifest.json"] = System.Text.Encoding.UTF8.GetBytes(manifest);
        _api.Files.Images[$"catalog-images/datasets/{published}/c.clean"] = [5];
        _api.Files.Images[$"catalog-images/datasets/{published}/private.clean"] = [6];
        _api.Files.Images[$"catalog-images/datasets/{dataset}/a.clean"] = [1, 2, 3];
        _api.Files.Images[$"catalog-images/datasets/{other}/b.clean"] = [4];
        _api.Files.Images[$"catalog-images/datasets/{dataset}/../{other}/b.clean"] = [4];

        async Task<HttpResponseMessage> PhotoAsync(string key) =>
            await program.GetAsync($"/computer/jobs/{job.Id}/photo?key={Uri.EscapeDataString(key)}", Ct);

        (await program.GetStringAsync($"/computer/jobs/{job.Id}/manifest", Ct)).ShouldBe(manifest);
        (await (await PhotoAsync($"datasets/{dataset}/a.clean")).Content.ReadAsByteArrayAsync(Ct)).ShouldBe([1, 2, 3]);
        (await PhotoAsync($"datasets/{dataset}/missing.clean")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        // Somebody else has published it, and the dataset uses it where it is.
        (await (await PhotoAsync($"datasets/{published}/c.clean")).Content.ReadAsByteArrayAsync(Ct)).ShouldBe([5]);
        (await PhotoAsync($"datasets/{published}/private.clean")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await PhotoAsync($"datasets/{published}/gone.clean")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await PhotoAsync($"datasets/{other}/b.clean")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await PhotoAsync($"datasets/{dataset}/../{other}/b.clean")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Job_gets_the_description_and_all_photos_of_the_version_it_was_started_with(bool descriptionFirst)
    {
        var ownerId = Guid.NewGuid();
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(ownerId, "admin");
        var published = $"datasets/{Guid.NewGuid()}";
        var (versionA, versionB) = ($"exports/{dataset}/a/manifest.json", $"exports/{dataset}/b/manifest.json");
        var manifestA = $$"""{"images":[{"key":"{{published}}/old.clean"},{"key":"{{published}}/deleted.clean"}]}""";
        _api.Files.Images[$"catalog-images/{versionA}"] = System.Text.Encoding.UTF8.GetBytes(manifestA);
        _api.Files.Images[$"catalog-images/{versionB}"] = System.Text.Encoding.UTF8.GetBytes($$"""{"images":[{"key":"{{published}}/new.clean"}]}""");
        _api.Files.Images[$"catalog-images/{published}/old.clean"] = [1];
        _api.Files.Images[$"catalog-images/{published}/new.clean"] = [2];
        await _scenario.AnnounceAsync(ownerId, dataset, versionA, "keys");
        var (program, _) = await ConnectAsync(owner);
        await ChooseAsync(owner, "OwnComputer");
        await Scenario.StartAsync(owner, dataset);
        Task ChangeAsync() => _scenario.AnnounceAsync(ownerId, dataset, versionB, "keys", "wallet");

        if (!descriptionFirst)
        {
            await ChangeAsync();
        }

        var job = (await NextAsync(program))!;
        var description = await program.GetStringAsync($"/computer/jobs/{job.Id}/manifest", Ct);
        if (descriptionFirst)
        {
            await ChangeAsync();
        }

        async Task<HttpStatusCode> PhotoAsync(string name) => (await program.GetAsync($"/computer/jobs/{job.Id}/photo?key={published}/{name}", Ct)).StatusCode;
        job.Labels.ShouldBe(["keys"]);
        description.ShouldBe(manifestA);
        (await PhotoAsync("old.clean")).ShouldBe(HttpStatusCode.OK);
        (await PhotoAsync("deleted.clean")).ShouldBe(HttpStatusCode.NotFound);
        (await PhotoAsync("new.clean")).ShouldBe(HttpStatusCode.NotFound, "it is not in the version of this job");
    }

    [Fact]
    public async Task Job_from_before_versions_were_kept_reads_the_description_of_its_dataset()
    {
        var (_, program, _, dataset, job) = await RunningOnLaptopAsync();
        _api.Files.Images[$"catalog-images/exports/{dataset}/manifest.json"] = "{}"u8.ToArray();
        await using (var scope = _api.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<TrainingDb>().Database.ExecuteSqlAsync($"""UPDATE training_jobs SET "ManifestKey" = NULL WHERE "Id" = {job.Id}""", Ct);
        }

        (await program.GetStringAsync($"/computer/jobs/{job.Id}/manifest", Ct)).ShouldBe("{}");
    }

    [Fact]
    public async Task Waiting_job_keeps_its_version_when_it_goes_to_the_cluster_instead()
    {
        var admin = _api.CreateClientFor(null, "admin");
        var (_, computer) = await ConnectAsync(admin, "RemoteServer");
        var ownerId = Guid.NewGuid();
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(ownerId);
        var job = await Scenario.StartAsync(owner, dataset);
        await _scenario.AnnounceAsync(ownerId, dataset, $"exports/{dataset}/b/manifest.json", "keys");

        (await admin.DeleteAsync($"/computers/{computer.Id}", Ct)).EnsureSuccessStatusCode();

        var request = await _scenario.OutboxAsync<Contracts.Training.V1.TrainingRequested>("training.job-requests", job.Id.ToString());
        request.ManifestKey.ShouldBe($"exports/{dataset}/manifest.json");
        request.Labels.ShouldBe(["uah-100", "uah-500"]);
    }

    [Fact]
    public async Task Reports_and_an_uploaded_model_become_a_model_version()
    {
        var (owner, program, _, _, job) = await RunningOnLaptopAsync();

        (await program.PostAsJsonAsync($"/computer/jobs/{job.Id}/progress", new ProgressRequest(1, 2, 2.1, 0.4), Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!.History.ShouldHaveSingleItem().Map50.ShouldBe(0.4);

        var success = new SucceededRequest(new MetricsRequest(0.82, 0.51, 0.9, 0.77));
        var early = await program.PostAsJsonAsync($"/computer/jobs/{job.Id}/succeeded", success, Ct);
        early.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CodeOf(early)).ShouldBe("ModelMissing");

        var junk = await program.PutAsync($"/computer/jobs/{job.Id}/files/model.onnx", new ByteArrayContent([7, 7]), Ct);
        junk.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await CodeOf(junk)).ShouldBe("InvalidModel");
        byte[] onnx = [0x08, 0x08, 0x3A, 0x03, 0x12, 0x01, 0x67];
        (await program.PutAsync($"/computer/jobs/{job.Id}/files/model.onnx", new ByteArrayContent(onnx), Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await program.PutAsync($"/computer/jobs/{job.Id}/files/evil.exe", new ByteArrayContent([7]), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await program.PostAsJsonAsync($"/computer/jobs/{job.Id}/succeeded", success, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        _api.Files.Models[$"jobs/{job.Id}/model.onnx"].ShouldBe(onnx);
        (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!.Status.ShouldBe("Succeeded");
        var model = (await owner.GetFromJsonAsync<ModelResponse[]>("/models", Ct))!.ShouldHaveSingleItem();
        (model.HasBlob, model.Metrics.Map50).ShouldBe((false, 0.82));
        (await program.PutAsync($"/computer/jobs/{job.Id}/files/model.onnx", new ByteArrayContent([6]), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await NextAsync(program)).ShouldBeNull();
    }

    [Fact]
    public async Task Computer_learns_that_its_job_was_cancelled_and_gets_it_back_after_a_crash()
    {
        var (owner, program, _, _, job) = await RunningOnLaptopAsync();

        (await NextAsync(program))!.Id.ShouldBe(job.Id); // the program was restarted in the middle of the job
        (await program.GetFromJsonAsync<ComputerJobStateResponse>($"/computer/jobs/{job.Id}", Ct))!.Active.ShouldBeTrue();
        await owner.PostAsync($"/jobs/{job.Id}/cancel", null, Ct);

        (await program.GetFromJsonAsync<ComputerJobStateResponse>($"/computer/jobs/{job.Id}", Ct))!.Active.ShouldBeFalse();
        (await NextAsync(program)).ShouldBeNull();
    }

    [Fact]
    public async Task Failure_reason_reaches_the_owner_of_the_computer()
    {
        var (owner, program, _, _, job) = await RunningOnLaptopAsync();

        await program.PostAsJsonAsync($"/computer/jobs/{job.Id}/failed", new FailedRequest("Out of memory"), Ct);

        var failed = (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!;
        (failed.Status, failed.Error).ShouldBe(("Failed", "Out of memory"));
    }

    [Fact]
    public async Task Disconnected_computer_loses_access_and_its_job_fails()
    {
        var (owner, program, computer, _, job) = await RunningOnLaptopAsync();
        var listed = (await owner.GetFromJsonAsync<ComputerResponse[]>("/computers", Ct))!.ShouldHaveSingleItem();
        (listed.Id, listed.Name, listed.Online).ShouldBe((computer.Id, "Ноутбук", true));

        (await _api.CreateClientFor(roles: "admin").DeleteAsync($"/computers/{computer.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await owner.DeleteAsync($"/computers/{computer.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await program.PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await owner.GetFromJsonAsync<ComputerResponse[]>("/computers", Ct))!.ShouldBeEmpty();
        (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!.Status.ShouldBe("Failed");
    }

    [Fact]
    public async Task Admin_training_someone_elses_dataset_never_brings_the_photos_to_their_own_computer()
    {
        var (_, dataset) = await _scenario.ReadyDatasetAsync(roles: "admin");
        var admin = _api.CreateClientFor(null, "admin");
        var (adminsLaptop, _) = await ConnectAsync(admin);
        await ChooseAsync(admin, "OwnComputer");

        (await Scenario.StartAsync(admin, dataset)).Place.ShouldBe("RemoteServer");

        (await NextAsync(adminsLaptop)).ShouldBeNull();
    }

    [Fact]
    public async Task Up_to_ten_computers_with_a_name_can_be_connected()
    {
        var user = _api.CreateClientFor(roles: "admin");
        (await CodeOf(await user.PostAsJsonAsync("/computers", new ConnectComputerRequest(null, "OwnComputer"), Ct))).ShouldBe("InvalidComputerName");
        for (var i = 0; i < 10; i++)
        {
            await ConnectAsync(user);
        }

        (await CodeOf(await user.PostAsJsonAsync("/computers", new ConnectComputerRequest("11", "OwnComputer"), Ct))).ShouldBe("TooManyComputers");
    }

    [Fact]
    public async Task Without_workers_in_the_cluster_a_training_needs_a_server_computer_that_may_be_switched_off()
    {
        await using var cloud = _api.WithWebHostBuilder(b => b.UseSetting("Compute:ClusterWorkers", "false"));
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        using var user = cloud.CreateClient();
        user.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        var refused = await user.PostAsJsonAsync("/jobs", new StartJobRequest(dataset, 2), Ct);
        (refused.StatusCode, await CodeOf(refused)).ShouldBe((HttpStatusCode.Conflict, "NoServer"));

        var admin = _api.CreateClientFor(null, "admin");
        var (server, computer) = await ConnectAsync(admin, "RemoteServer");
        var job = await Scenario.StartAsync(user, dataset); // the computer has not asked for work yet
        var taken = await NextAsync(server);
        await admin.DeleteAsync($"/computers/{computer.Id}", Ct);

        taken!.Id.ShouldBe(job.Id);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Jobs_that_waited_for_the_last_server_computer_do_not_wait_for_nothing(bool clusterWorkers)
    {
        await using var site = _api.WithWebHostBuilder(b => b.UseSetting("Compute:ClusterWorkers", clusterWorkers ? "true" : "false"));
        var admin = _api.CreateClientFor(null, "admin");
        using var adminHere = site.CreateClient();
        adminHere.DefaultRequestHeaders.Authorization = admin.DefaultRequestHeaders.Authorization;
        var (_, first) = await ConnectAsync(admin, "RemoteServer");
        var (_, second) = await ConnectAsync(admin, "RemoteServer");
        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);

        (await adminHere.DeleteAsync($"/computers/{first.Id}", Ct)).EnsureSuccessStatusCode();
        (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!.Status.ShouldBe("Queued", "the other computer can take it");
        (await adminHere.DeleteAsync($"/computers/{second.Id}", Ct)).EnsureSuccessStatusCode();

        if (clusterWorkers)
        {
            await _scenario.OutboxAsync<Contracts.Training.V1.TrainingRequested>("training.job-requests", job.Id.ToString());
        }
        else
        {
            var failed = (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!;
            (failed.Status, failed.Error).ShouldBe(("Failed", FailureCodes.ComputerDisconnected));
        }
    }

    [Fact]
    public async Task Jobs_that_waited_for_the_last_own_computer_end_when_it_is_disconnected()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(roles: "admin");
        var (_, computer) = await ConnectAsync(owner);
        await ChooseAsync(owner, "OwnComputer");
        var job = await Scenario.StartAsync(owner, dataset);

        await owner.DeleteAsync($"/computers/{computer.Id}", Ct);

        var failed = (await owner.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!;
        (failed.Status, failed.Error).ShouldBe(("Failed", FailureCodes.ComputerDisconnected));
    }

    [Fact]
    public async Task A_block_does_not_end_the_owners_own_training_and_the_computer_is_not_shown_as_working()
    {
        var (owner, dataset) = await _scenario.ReadyDatasetAsync(roles: "admin");
        var (program, computer) = await ConnectAsync(owner);
        await ChooseAsync(owner, "OwnComputer");
        var job = await Scenario.StartAsync(owner, dataset, epochs: 2);
        await NextAsync(program);
        await using var scope = _api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TrainingDb>();
        await db.Computers.Where(c => c.Id == computer.Id).ExecuteUpdateAsync(s => s.SetProperty(c => c.LastSeenAt, (DateTimeOffset?)null), Ct);
        var ownerId = (await db.Jobs.SingleAsync(j => j.Id == job.Id, Ct)).OwnerId.ToString();

        await _scenario.DeliverAsync(new UserBlocked { UserId = ownerId, BlockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, ownerId);

        (await program.GetAsync($"/computer/jobs/{job.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await db.Jobs.AsNoTracking().SingleAsync(j => j.Id == job.Id, Ct)).Status.ShouldBe(JobStatus.Running);
        (await db.Computers.AsNoTracking().SingleAsync(c => c.Id == computer.Id, Ct)).LastSeenAt.ShouldBeNull();
        await _scenario.DeliverAsync(new UserUnblocked { UserId = ownerId, UnblockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow.AddSeconds(1)) }, ownerId);
        (await program.PostAsJsonAsync($"/computer/jobs/{job.Id}/progress", new { epoch = 1, epochs = 2, loss = 1.0, map50 = 0.1 }, Ct)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task A_blocked_owners_server_computer_does_not_stall_other_users_trainings()
    {
        // An admin owns the only connected server computer, then gets blocked. The cluster has workers
        // (the default), so another user's remote training must go to the cluster, not wait for a computer
        // that is now refused: the blocked owner's server computer is excluded from routing, so the job
        // is handed to the broker (a TrainingRequested event) instead of stalling.
        var adminId = Guid.NewGuid();
        var admin = _api.CreateClientFor(adminId, "admin");
        var (_, computer) = await ConnectAsync(admin, "RemoteServer");
        try
        {
            var blockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow);
            (await _scenario.DeliverAsync(new UserBlocked { UserId = adminId.ToString(), BlockedAt = blockedAt }, adminId.ToString())).ShouldBe(InboxResult.Handled);

            var (other, otherDataset) = await _scenario.ReadyDatasetAsync();
            var job = await Scenario.StartAsync(other, otherDataset);

            // The blocked admin's server computer is excluded from routing, so the job goes to the broker
            // (a TrainingRequested event) instead of waiting for a computer that is now refused.
            await _scenario.OutboxAsync<Contracts.Training.V1.TrainingRequested>("training.job-requests", job.Id.ToString());
        }
        finally
        {
            await admin.DeleteAsync($"/computers/{computer.Id}", Ct);
        }
    }

    [Fact]
    public async Task Blocking_an_admin_fails_the_job_their_server_computer_was_running()
    {
        var adminId = Guid.NewGuid();
        var admin = _api.CreateClientFor(adminId, "admin");
        var (server, computer) = await ConnectAsync(admin, "RemoteServer");
        try
        {
            var (other, otherDataset) = await _scenario.ReadyDatasetAsync();
            var job = await Scenario.StartAsync(other, otherDataset);
            (await NextAsync(server))!.Id.ShouldBe(job.Id); // the server computer is running the other user's job

            // The admin is blocked: the computer can no longer report, so the job must not stay running forever;
            // it fails (and reroutes) just as a disconnect would, rather than hanging until the inactivity sweep.
            (await _scenario.DeliverAsync(new UserBlocked { UserId = adminId.ToString(), BlockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, adminId.ToString())).ShouldBe(InboxResult.Handled);

            var failed = (await other.GetFromJsonAsync<JobResponse>($"/jobs/{job.Id}", Ct))!;
            failed.Status.ShouldBe("Failed");
            failed.Error.ShouldBe(FailureCodes.ComputerDisconnected);
        }
        finally
        {
            await admin.DeleteAsync($"/computers/{computer.Id}", Ct);
        }
    }

    [Fact]
    public async Task Blocking_the_last_server_computer_sends_waiting_remote_jobs_to_the_cluster()
    {
        var adminId = Guid.NewGuid();
        var admin = _api.CreateClientFor(adminId, "admin");
        var (_, computer) = await ConnectAsync(admin, "RemoteServer");
        try
        {
            var (other, otherDataset) = await _scenario.ReadyDatasetAsync();
            var job = await Scenario.StartAsync(other, otherDataset);

            // With the server computer connected the job waits for it; it is not handed to the broker yet.
            await using (var scope = _api.Services.CreateAsyncScope())
            {
                var outbox = scope.ServiceProvider.GetRequiredService<TrainingDb>().Set<OutboxMessage>();
                (await outbox.AnyAsync(m => m.Key == job.Id.ToString(), Ct)).ShouldBeFalse();
            }

            // Blocking the admin removes the only server computer, so the waiting job moves to the cluster.
            (await _scenario.DeliverAsync(new UserBlocked { UserId = adminId.ToString(), BlockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, adminId.ToString())).ShouldBe(InboxResult.Handled);

            await _scenario.OutboxAsync<Contracts.Training.V1.TrainingRequested>("training.job-requests", job.Id.ToString());
        }
        finally
        {
            await admin.DeleteAsync($"/computers/{computer.Id}", Ct);
        }
    }

    [Fact]
    public async Task Users_access_token_is_not_a_computer_key()
    {
        (await _api.CreateClientFor().PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await _api.CreateClientForComputer("wrong").PostAsync("/computer/jobs/next", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Server_computer_is_connected_by_an_admin_and_takes_everyones_jobs_instead_of_the_broker()
    {
        var refused = await _api.CreateClientFor().PostAsJsonAsync("/computers", new ConnectComputerRequest("ПК", "RemoteServer"), Ct);
        refused.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        var admin = _api.CreateClientFor(null, "admin");
        var (server, computer) = await ConnectAsync(admin, "RemoteServer");
        try
        {
            var (first, firstDataset) = await _scenario.ReadyDatasetAsync();
            var (second, secondDataset) = await _scenario.ReadyDatasetAsync();
            var a = await Scenario.StartAsync(first, firstDataset);
            var b = await Scenario.StartAsync(second, secondDataset);

            var taken = await Task.WhenAll(NextAsync(server), NextAsync(server)); // two requests at once: still one job per computer

            taken.ShouldAllBe(j => j != null && j.Id == a.Id);
            await server.PostAsJsonAsync($"/computer/jobs/{a.Id}/failed", new FailedRequest("test"), Ct);
            (await NextAsync(server))!.Id.ShouldBe(b.Id);
            await server.PostAsJsonAsync($"/computer/jobs/{b.Id}/failed", new FailedRequest("test"), Ct);
            await using var scope = _api.Services.CreateAsyncScope();
            var sent = scope.ServiceProvider.GetRequiredService<TrainingDb>().Set<OutboxMessage>();
            (await sent.AnyAsync(m => m.Key == a.Id.ToString() || m.Key == b.Id.ToString(), Ct)).ShouldBeFalse();
        }
        finally
        {
            await admin.DeleteAsync($"/computers/{computer.Id}", Ct);
        }

        var (owner, dataset) = await _scenario.ReadyDatasetAsync();
        var job = await Scenario.StartAsync(owner, dataset);
        await _scenario.OutboxAsync<Contracts.Training.V1.TrainingRequested>("training.job-requests", job.Id.ToString()); // back to the broker
    }
}
