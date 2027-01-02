using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Devices.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Contracts.Packager.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Devices.Api.Endpoints;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;
using SensePath.Devices.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Devices.IntegrationTests;

public sealed class DevicesApiTests(DevicesApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private static int _homes;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<InboxResult> DeliverAsync(IMessage payload, string aggregateId)
    {
        var envelope = new EventEnvelope
        {
            EventId = Guid.NewGuid().ToString(),
            EventType = payload.Descriptor.FullName,
            AggregateId = aggregateId,
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(payload),
        }.ToByteArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var processor = new InboxProcessor<DevicesDb>(
            scope.ServiceProvider.GetRequiredService<DevicesDb>(),
            scope.ServiceProvider,
            scope.ServiceProvider.GetRequiredService<EventHandlerRegistry>(),
            "devices",
            TimeProvider.System);
        return await processor.ProcessAsync(envelope, Ct);
    }

    private async Task<T> OutboxAsync<T>(string topic, string key)
        where T : IMessage<T>, new()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DevicesDb>();
        var rows = await db.Set<OutboxMessage>().Where(m => m.Topic == topic && m.Key == key).ToListAsync(Ct);
        return rows.Select(r => EventEnvelope.Parser.ParseFrom(r.Payload).Payload).Single(p => p.Is(new T().Descriptor)).Unpack<T>();
    }

    private Task<Guid> PublishModelAsync(params string[] labels) => PublishModelAsync(Guid.NewGuid(), Guid.NewGuid(), true, labels);

    private async Task<Guid> PublishModelAsync(Guid id, Guid ownerId, bool shared, params string[] labels) =>
        await PublishModelAsync(id, Guid.NewGuid(), ownerId, shared, labels);

    private async Task<Guid> PublishModelAsync(Guid id, Guid datasetId, Guid ownerId, bool shared, string[] labels, bool starter = false)
    {
        var published = new ModelPublished
        {
            ModelId = id.ToString(),
            DatasetId = datasetId.ToString(),
            OwnerId = ownerId.ToString(),
            Shared = shared,
            Starter = starter,
            Version = 3,
            OnnxKey = $"jobs/{id}/model.onnx",
            BlobKey = $"jobs/{id}/model.blob",
            Metrics = new SensePath.Contracts.Training.V1.ModelMetrics { Map50 = 0.8 },
            PublishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
        };
        published.Labels.AddRange(labels.Length > 0 ? labels : ["uah-100", "uah-500"]);
        (await DeliverAsync(published, id.ToString())).ShouldBe(InboxResult.Handled);
        return id;
    }

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response) => (await response.Content.ReadFromJsonAsync<T>(Json, Ct))!;

    private async Task<(HttpClient Device, Guid DeviceId)> PairAsync(HttpClient owner, string name = "Окуляри")
    {
        // Each pair is in a home of its own.
        var home = $"198.18.0.{Interlocked.Increment(ref _homes)}";
        async Task<T> FromHomeAsync<T>(HttpClient client, HttpMethod method, string path, HttpContent? content = null)
        {
            using var request = new HttpRequestMessage(method, path) { Content = content };
            request.Headers.Add("X-Forwarded-For", home);
            return await ReadAsync<T>((await client.SendAsync(request, Ct)).EnsureSuccessStatusCode());
        }

        var device = factory.CreateClient();
        var shown = await FromHomeAsync<ShowResponse>(device, HttpMethod.Post, "/device/visible", JsonContent.Create(new ShowRequest(name)));
        var visible = (await FromHomeAsync<List<VisibleDeviceResponse>>(owner, HttpMethod.Get, "/visible-devices")).Single();
        var paired = await FromHomeAsync<DeviceResponse>(owner, HttpMethod.Post, $"/visible-devices/{visible.Id}/pair");
        device.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Device", shown.Token);
        return (device, paired.Id);
    }

    [Fact]
    public async Task A_blocked_owners_device_is_refused_until_the_block_is_lifted()
    {
        var ownerId = Guid.NewGuid();
        var (device, _) = await PairAsync(factory.CreateClientFor(ownerId));
        (await device.GetAsync("/device/signing-keys", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

        var blocked = new UserBlocked { UserId = ownerId.ToString(), BlockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) };
        (await DeliverAsync(blocked, ownerId.ToString())).ShouldBe(InboxResult.Handled);

        (await device.GetAsync("/device/signing-keys", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        // An unblock that predates the block (events can arrive out of order) must not lift it.
        var staleUnblock = new UserUnblocked { UserId = ownerId.ToString(), UnblockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow.AddMinutes(-5)) };
        (await DeliverAsync(staleUnblock, ownerId.ToString())).ShouldBe(InboxResult.Handled);
        (await device.GetAsync("/device/signing-keys", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        var unblocked = new UserUnblocked { UserId = ownerId.ToString(), UnblockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow.AddMinutes(5)) };
        (await DeliverAsync(unblocked, ownerId.ToString())).ShouldBe(InboxResult.Handled);

        (await device.GetAsync("/device/signing-keys", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task A_block_that_arrives_before_pairing_still_refuses_the_device()
    {
        // The account is blocked while it has no device yet; a pairing code issued earlier is then redeemed.
        // The block, recorded even with no device, must refuse the newly paired device.
        var ownerId = Guid.NewGuid();
        var blocked = new UserBlocked { UserId = ownerId.ToString(), BlockedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) };
        (await DeliverAsync(blocked, ownerId.ToString())).ShouldBe(InboxResult.Handled);

        var (device, _) = await PairAsync(factory.CreateClientFor(ownerId));

        (await device.GetAsync("/device/signing-keys", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task A_paired_device_gets_the_keys_that_sign_packages()
    {
        const string Pem = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAGb9ECWmEzf6FQbrBZ9w7lshQhqowtrbLDFw4rXAxZuE=\n-----END PUBLIC KEY-----\n";
        factory.Keys.Put("0f1e2d3c4b5a6978", Pem);
        var (device, _) = await PairAsync(factory.CreateClientFor());

        var keys = await ReadAsync<SigningKeyResponse[]>(await device.GetAsync("/device/signing-keys", Ct));

        keys.ShouldContain(k => k.KeyId == "0f1e2d3c4b5a6978" && k.Pem == Pem);
        (await factory.CreateClient().GetAsync("/device/signing-keys", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task New_user_builds_a_package_of_the_ready_made_model_with_the_default_settings()
    {
        var user = factory.CreateClientFor();
        var starter = await PublishModelAsync(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), shared: true, ["cup", "keys"], starter: true);
        await PublishModelAsync("later");

        var models = await ReadAsync<List<ModelResponse>>(await user.GetAsync("/models", Ct));
        models[0].Id.ShouldBe(starter, "the ready-made model comes first, whatever was published after it");
        models[0].Starter.ShouldBeTrue();
        models.Skip(1).ShouldAllBe(m => !m.Starter);

        var requested = await user.PostAsJsonAsync("/packages", new RequestPackage(starter), Json, Ct);
        requested.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        var package = await OutboxAsync<PackageRequested>("devices.package-requested", (await ReadAsync<PackageResponse>(requested)).Id.ToString());
        package.ConfigVersion.ShouldBe(1);
    }

    [Fact]
    public async Task Settings_start_from_defaults_and_every_save_is_a_new_version()
    {
        var owner = factory.CreateClientFor();

        var initial = await ReadAsync<ConfigResponse>(await owner.GetAsync("/config", Ct));
        initial.Settings.Language.ShouldBe("uk");

        var first = await owner.PutAsJsonAsync("/config", initial.Settings with { Volume = 40, Direction = DirectionFormat.Clock }, Json, Ct);
        first.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await ReadAsync<ConfigResponse>(first)).Version.ShouldBe(1);
        var second = await ReadAsync<ConfigResponse>(await owner.PutAsJsonAsync("/config", initial.Settings with { SpeechRate = 1.5 }, Json, Ct));
        second.Version.ShouldBe(2);

        var history = await ReadAsync<List<ConfigResponse>>(await owner.GetAsync("/config/history", Ct));
        history.Select(h => h.Version).ShouldBe([2, 1]);
        history[1].Settings.Direction.ShouldBe(DirectionFormat.Clock);
        (await ReadAsync<ConfigResponse>(await owner.GetAsync("/config", Ct))).Settings.SpeechRate.ShouldBe(1.5);
    }

    [Fact]
    public async Task Settings_changed_in_another_window_are_not_overwritten()
    {
        var owner = factory.CreateClientFor();
        var initial = await ReadAsync<ConfigResponse>(await owner.GetAsync("/config", Ct));
        initial.Version.ShouldBe(0);

        (await owner.PutAsJsonAsync("/config?replaces=0", initial.Settings with { Volume = 40 }, Json, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

        var late = await owner.PutAsJsonAsync("/config?replaces=0", initial.Settings with { SpeechRate = 1.5 }, Json, Ct);
        late.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await late.Content.ReadAsStringAsync(Ct)).ShouldContain("ConfigChanged");
        (await ReadAsync<ConfigResponse>(await owner.PutAsJsonAsync("/config?replaces=1", initial.Settings with { SpeechRate = 1.5 }, Json, Ct))).Version.ShouldBe(2);
    }

    [Theory]
    [InlineData("uk", "robot")]
    [InlineData("en", "uk_UA-ukrainian_tts-medium")]
    public async Task A_voice_the_device_does_not_have_is_refused(string language, string voice)
    {
        var response = await factory.CreateClientFor().PutAsJsonAsync("/config", DeviceSettings.Default with { Language = language, Voice = voice }, Json, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidVoice");
    }

    [Fact]
    public async Task Wrong_settings_are_refused_with_a_code()
    {
        var owner = factory.CreateClientFor();
        var joystick = new Dictionary<string, string>(DeviceSettings.Default.Joystick) { ["confirm"] = "up" };

        var response = await owner.PutAsJsonAsync("/config", DeviceSettings.Default with { Joystick = joystick }, Json, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidJoystick");
    }

    [Fact]
    public async Task A_code_pairs_one_device_that_then_authenticates_until_revoked()
    {
        var owner = factory.CreateClientFor();
        var (device, deviceId) = await PairAsync(owner);

        (await device.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var listed = await ReadAsync<List<DeviceResponse>>(await owner.GetAsync("/devices", Ct));
        listed.Single().Name.ShouldBe("Окуляри");
        listed.Single().LastSeenAt.ShouldNotBeNull();

        (await owner.DeleteAsync($"/devices/{deviceId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await device.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Support_sees_the_devices_and_the_name_of_the_configuration_only()
    {
        var ownerId = Guid.NewGuid();
        var owner = factory.CreateClientFor(ownerId);
        var (device, _) = await PairAsync(owner);
        await device.GetAsync("/device/package", Ct);
        var support = factory.CreateClientFor(null, "support");

        var person = await ReadAsync<PersonForSupportResponse>(await support.GetAsync($"/support/people/{ownerId}", Ct));
        person.Devices.ShouldHaveSingleItem().Name.ShouldBe("Окуляри");
        (person.Devices[0].LastSeenAt is null, person.Devices[0].Newest, person.Configuration).ShouldBe((false, false, null));

        await owner.PostAsJsonAsync("/packages", new RequestPackage(await PublishModelAsync("keys")), Ct);
        person = await ReadAsync<PersonForSupportResponse>(await support.GetAsync($"/support/people/{ownerId}", Ct));
        person.Configuration.ShouldNotBeNull().Status.ShouldBe("Requested");
        person.Configuration.Name.ShouldNotBeEmpty();
    }

    [Fact]
    public async Task A_bad_token_is_refused()
    {
        var anonymous = factory.CreateClient();
        anonymous.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Device", "not-a-token");

        (await anonymous.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task A_package_removed_while_its_file_arrives_does_not_keep_the_file()
    {
        var ownerId = Guid.NewGuid();
        var model = await PublishModelAsync("keys");
        var package = await ReadAsync<PackageResponse>(await factory.CreateClientFor(ownerId).PostAsJsonAsync("/packages", new RequestPackage(model), Ct));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DevicesDb>();
        var read = await db.Packages.SingleAsync(p => p.Id == package.Id, Ct);
        await using (var other = factory.Services.CreateAsyncScope())
        {
            var its = other.ServiceProvider.GetRequiredService<DevicesDb>();
            (await its.Packages.SingleAsync(p => p.Id == package.Id, Ct)).Built("device-packages", "packages/a.zip", 1, "00", DateTimeOffset.UtcNow);
            await its.SaveChangesAsync(Ct);
        }

        read.Remove(); // it has not seen the file, so nobody would delete it

        // The event is handled again and then sees the file.
        await Should.ThrowAsync<DbUpdateConcurrencyException>(() => db.SaveChangesAsync(Ct));
    }

    [Fact]
    public async Task Devices_that_become_visible_are_counted_for_each_real_address_the_gateway_reports()
    {
        await using var strict = factory.WithWebHostBuilder(b => b.UseSetting("Pairing:AttemptsPerMinute", "2"));
        async Task<HttpStatusCode> ShowFrom(string address)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/device/visible") { Content = JsonContent.Create(new ShowRequest("x")) };
            request.Headers.Add("X-Forwarded-For", address);
            return (await strict.CreateClient().SendAsync(request, Ct)).StatusCode;
        }

        (await ShowFrom("192.0.2.1")).ShouldBe(HttpStatusCode.Created);
        (await ShowFrom("192.0.2.1")).ShouldBe(HttpStatusCode.Created);
        (await ShowFrom("192.0.2.1")).ShouldBe(HttpStatusCode.TooManyRequests);
        (await ShowFrom("192.0.2.2")).ShouldBe(HttpStatusCode.Created);
    }

    [Fact]
    public async Task Package_goes_from_request_to_packager_to_device_with_a_delivery_log()
    {
        var owner = factory.CreateClientFor();
        await owner.PutAsJsonAsync("/config", DeviceSettings.Default with { Volume = 55 }, Json, Ct);
        var modelId = await PublishModelAsync();
        var models = await ReadAsync<List<ModelResponse>>(await owner.GetAsync("/models", Ct));
        models.ShouldContain(m => m.Id == modelId && m.HasBlob);

        var accepted = await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct);
        accepted.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        var package = await ReadAsync<PackageResponse>(accepted);
        package.Status.ShouldBe("Requested");
        package.ConfigVersion.ShouldBe(1);

        var request = await OutboxAsync<PackageRequested>("devices.package-requested", package.Id.ToString());
        request.Model.OnnxKey.ShouldBe($"jobs/{modelId}/model.onnx");
        request.Model.Bucket.ShouldBe("training-artifacts");
        request.Model.Labels.ShouldBe(["uah-100", "uah-500"]);
        JsonDocument.Parse(request.ConfigJson).RootElement.GetProperty("volume").GetInt32().ShouldBe(55);

        factory.Files.Put("device-packages", $"packages/{package.Id}.zip", [1, 2, 3]);
        (await DeliverAsync(new PackageBuilt { PackageId = package.Id.ToString(), Bucket = "device-packages", Key = $"packages/{package.Id}.zip", SizeBytes = 3, Sha256 = "abc", KeyId = "k1" }, package.Id.ToString()))
            .ShouldBe(InboxResult.Handled);
        (await ReadAsync<List<PackageResponse>>(await owner.GetAsync("/packages", Ct))).Single().Status.ShouldBe("Ready");
        (await owner.GetByteArrayAsync($"/packages/{package.Id}/file", Ct)).ShouldBe(new byte[] { 1, 2, 3 });

        var (device, deviceId) = await PairAsync(owner);
        var offered = await ReadAsync<DevicePackageResponse>(await device.GetAsync("/device/package", Ct));
        offered.Package.Id.ShouldBe(package.Id);
        offered.AlreadyInstalled.ShouldBeFalse();
        (await device.GetByteArrayAsync($"/device/packages/{package.Id}/file", Ct)).Length.ShouldBe(3);
        (await device.PostAsJsonAsync($"/device/packages/{package.Id}/report", new ReportRequest(DeliveryKind.Installed, "signature ok"), Json, Ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await ReadAsync<DevicePackageResponse>(await device.GetAsync("/device/package", Ct))).AlreadyInstalled.ShouldBeTrue();
        (await ReadAsync<List<DeviceResponse>>(await owner.GetAsync("/devices", Ct))).Single().InstalledPackageId.ShouldBe(package.Id);
        var log = await ReadAsync<List<DeliveryResponse>>(await owner.GetAsync("/deliveries", Ct));
        log.Select(l => l.Kind).ShouldBe(["Installed", "Downloaded"]);
        log.ShouldAllBe(l => l.DeviceId == deviceId);
    }

    [Fact]
    public async Task Failed_package_is_shown_without_technical_text_and_cannot_be_downloaded()
    {
        var owner = factory.CreateClientFor();
        var package = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(await PublishModelAsync()), Ct));

        await DeliverAsync(new PackageFailed { PackageId = package.Id.ToString(), Reason = "model.onnx missing" }, package.Id.ToString());

        var listed = (await ReadAsync<List<PackageResponse>>(await owner.GetAsync("/packages", Ct))).Single();
        listed.Status.ShouldBe("Failed");
        listed.Error.ShouldBeNull("the technical reason is for admins");
        (await owner.GetAsync($"/packages/{package.Id}/file", Ct)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Package_the_packager_never_answered_about_fails_after_a_day()
    {
        var owner = factory.CreateClientFor();
        var modelId = await PublishModelAsync();
        var old = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct));
        var recent = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct));
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<DevicesDb>().Packages.Where(p => p.Id == old.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.RequestedAt, DateTimeOffset.UtcNow.AddHours(-25)), Ct);

        await scope.ServiceProvider.GetRequiredService<PackageResults>().GiveUpAsync(Ct);

        var listed = await ReadAsync<List<PackageResponse>>(await owner.GetAsync("/packages", Ct));
        listed.Single(p => p.Id == old.Id).Status.ShouldBe("Failed");
        listed.Single(p => p.Id == recent.Id).Status.ShouldBe("Requested");
    }

    [Theory]
    [InlineData("/device/visible", "{}")]
    [InlineData("/device/visible", """{"name":null}""")]
    [InlineData("/packages", "{}")]
    [InlineData("/packages", "null")]
    public async Task A_request_with_missing_fields_is_refused(string path, string body)
    {
        using var content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");

        (await factory.CreateClientFor().PostAsync(path, content, Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("PUT", "/config", "{bad json")]
    [InlineData("PUT", "/config", "")]
    public async Task A_body_that_cannot_be_read_gets_a_400_with_an_explanation(string method, string path, string body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Parse(method), path) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };

        var response = await factory.CreateClientFor().SendAsync(request, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType.ShouldNotBeNull().MediaType.ShouldBe("application/problem+json");
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidRequest");
    }

    [Theory]
    [InlineData("uncertainty", "\"zzz\"")]
    [InlineData("direction", "\"zzz\"")]
    [InlineData("direction", "99")]
    public async Task An_unknown_choice_in_the_settings_is_refused(string setting, string value)
    {
        var settings = JsonSerializer.SerializeToNode(DeviceSettings.Default, Json)!;
        settings[setting].ShouldNotBeNull();
        settings[setting] = System.Text.Json.Nodes.JsonNode.Parse(value);

        var response = await factory.CreateClientFor().PutAsJsonAsync("/config", settings, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidRequest");
    }

    [Fact]
    public async Task A_model_its_owner_does_not_share_is_only_for_them()
    {
        var ownerId = Guid.NewGuid();
        var (owner, other) = (factory.CreateClientFor(ownerId), factory.CreateClientFor());
        var modelId = await PublishModelAsync(Guid.NewGuid(), ownerId, shared: false);

        (await ReadAsync<List<ModelResponse>>(await owner.GetAsync("/models", Ct))).ShouldContain(m => m.Id == modelId);
        (await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct)).StatusCode.ShouldBe(HttpStatusCode.Accepted);
        (await ReadAsync<List<ModelResponse>>(await other.GetAsync("/models", Ct))).ShouldNotContain(m => m.Id == modelId);
        (await other.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        // The owner changed their mind: the same model is announced again.
        await PublishModelAsync(modelId, ownerId, shared: true);
        (await ReadAsync<List<ModelResponse>>(await other.GetAsync("/models", Ct))).ShouldContain(m => m.Id == modelId);
    }

    [Fact]
    public async Task Others_cannot_see_a_package_and_unpublished_models_cannot_be_packaged()
    {
        var owner = factory.CreateClientFor();
        var modelId = await PublishModelAsync();
        var package = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct));

        (await factory.CreateClientFor().GetAsync($"/packages/{package.Id}/file", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        await DeliverAsync(new ModelUnpublished { ModelId = modelId.ToString() }, modelId.ToString());
        (await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    private async Task<Guid> PersonalItemReadyAsync(Guid ownerId, string name, string classKey, DateTimeOffset readyAt, Guid? itemId = null)
    {
        var id = itemId ?? Guid.NewGuid();
        var ready = new PersonalItemReady
        {
            ItemId = id.ToString(),
            OwnerId = ownerId.ToString(),
            Name = name,
            ClassKey = classKey,
            Bucket = "datasets",
            ReadyAt = Timestamp.FromDateTimeOffset(readyAt),
        };
        ready.PhotoKeys.AddRange([$"{id}/1.clean.jpg", $"{id}/2.clean.jpg", $"{id}/3.clean.jpg"]);
        (await DeliverAsync(ready, id.ToString())).ShouldBe(InboxResult.Handled);
        return id;
    }

    [Fact]
    public async Task Packages_carry_the_owners_personal_items_of_classes_the_model_knows()
    {
        var ownerId = Guid.NewGuid();
        var owner = factory.CreateClientFor(ownerId);
        var modelId = await PublishModelAsync("keys", "cup");
        var now = DateTimeOffset.UtcNow;
        var keys = await PersonalItemReadyAsync(ownerId, "мої ключі", "keys", now);
        await PersonalItemReadyAsync(ownerId, "мій гаманець", "wallet", now);
        await PersonalItemReadyAsync(Guid.NewGuid(), "чужа чашка", "cup", now);
        var cup = await PersonalItemReadyAsync(ownerId, "моя чашка", "cup", now);
        await DeliverAsync(new PersonalItemRemoved { ItemId = cup.ToString(), OwnerId = ownerId.ToString(), RemovedAt = Timestamp.FromDateTimeOffset(now) }, cup.ToString());

        // An older event that arrives late does not bring back an old name.
        await PersonalItemReadyAsync(ownerId, "старі ключі", "keys", now.AddMinutes(-5), keys);

        var items = await ReadAsync<List<PersonalItemResponse>>(await owner.GetAsync("/personal-items", Ct));
        items.Select(i => i.Name).Order().ShouldBe(["мій гаманець", "мої ключі"]);
        items.Single(i => i.Id == keys).ReadyAt.ShouldBe(now, TimeSpan.FromMilliseconds(1));

        var package = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct));
        var inside = package.PersonalItems.ShouldHaveSingleItem();
        inside.Id.ShouldBe(keys);
        inside.ReadyAt.ShouldBe(items.Single(i => i.Id == keys).ReadyAt);

        // Changed before the package was requested, but heard of only now: the site must see that the package has the old one.
        await PersonalItemReadyAsync(ownerId, "мої ключі", "keys", now.AddMilliseconds(5), keys);
        (await ReadAsync<List<PersonalItemResponse>>(await owner.GetAsync("/personal-items", Ct))).Single(i => i.Id == keys).ReadyAt.ShouldNotBe(inside.ReadyAt);
        (await ReadAsync<List<PackageResponse>>(await owner.GetAsync("/packages", Ct))).Single().PersonalItems.ShouldBe([inside]);
        var request = await OutboxAsync<PackageRequested>("devices.package-requested", package.Id.ToString());
        var item = request.PersonalItems.ShouldHaveSingleItem();
        item.ItemId.ShouldBe(keys.ToString());
        item.Name.ShouldBe("мої ключі");
        item.ClassKey.ShouldBe("keys");
        item.Bucket.ShouldBe("datasets");
        item.PhotoKeys.Count.ShouldBe(3);
    }

    [Fact]
    public async Task Without_a_subscription_settings_and_new_packages_are_refused_but_the_device_keeps_its_package()
    {
        var ownerId = Guid.NewGuid();
        var owner = factory.CreateClientFor(ownerId);
        var modelId = await PublishModelAsync();
        var (device, _) = await PairAsync(owner);
        var package = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct));
        await DeliverAsync(new PackageBuilt { PackageId = package.Id.ToString(), Bucket = "device-packages", Key = $"packages/{package.Id}.zip", SizeBytes = 3, Sha256 = "abc", KeyId = "k1" }, package.Id.ToString());
        (await device.PostAsJsonAsync($"/device/packages/{package.Id}/report", new ReportRequest(DeliveryKind.Installed), Json, Ct)).EnsureSuccessStatusCode();
        factory.Entitlements.Expire(ownerId);

        var save = await owner.PutAsJsonAsync("/config", DeviceSettings.Default with { Volume = 30 }, Json, Ct);
        save.StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);
        (await save.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("code").GetString().ShouldBe("SubscriptionRequired");
        (await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct)).StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);

        (await owner.GetAsync("/config", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await device.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK, "it has this package already");
    }

    /// <summary>What catalog announces when an admin approves the labels of a dataset.</summary>
    private Task<InboxResult> ApproveDatasetAsync(Guid datasetId, Guid ownerId, params (string Key, string Name)[] classes) =>
        ApproveDatasetAsync(datasetId, ownerId, DateTimeOffset.UtcNow, classes);

    private Task<InboxResult> ApproveDatasetAsync(Guid datasetId, Guid ownerId, DateTimeOffset at, params (string Key, string Name)[] classes)
    {
        var ready = new DatasetReady { DatasetId = datasetId.ToString(), OwnerId = ownerId.ToString(), ApprovedAt = Timestamp.FromDateTimeOffset(at) };
        ready.Classes.AddRange(classes.Select(c => new DatasetClass { ClassId = Guid.NewGuid().ToString(), Key = c.Key, Name = c.Name }));
        return DeliverAsync(ready, datasetId.ToString());
    }

    [Fact]
    public async Task Packages_say_how_the_device_calls_the_classes()
    {
        var (datasetId, ownerId) = (Guid.NewGuid(), Guid.NewGuid());
        await ApproveDatasetAsync(datasetId, ownerId, ("my-cup", "Чашка"), ("keys", "Ключі"));
        (await ApproveDatasetAsync(datasetId, ownerId, ("my-cup", "Моя чашка"), ("keys", "Ключі"))).ShouldBe(InboxResult.Handled);
        await ApproveDatasetAsync(datasetId, ownerId, DateTimeOffset.UtcNow.AddHours(-1), ("my-cup", "Стара назва"));
        var model = await PublishModelAsync(Guid.NewGuid(), datasetId, ownerId, shared: true, ["my-cup", "keys"]);

        var package = await ReadAsync<PackageResponse>(await factory.CreateClientFor().PostAsJsonAsync("/packages", new RequestPackage(model), Ct));

        var names = (await OutboxAsync<PackageRequested>("devices.package-requested", package.Id.ToString())).Model.ClassNames;
        names.ShouldBe(new Dictionary<string, string> { ["my-cup"] = "Моя чашка", ["keys"] = "Ключі" }, ignoreOrder: true);
    }

    [Fact]
    public async Task A_shared_model_says_how_its_owner_calls_the_classes()
    {
        var (datasetId, ownerId) = (Guid.NewGuid(), Guid.NewGuid());
        await ApproveDatasetAsync(datasetId, ownerId, ("my-cup", "Моя чашка"), ("not-in-the-model", "Зайве"));
        var named = await PublishModelAsync(Guid.NewGuid(), datasetId, ownerId, shared: true, ["my-cup", "keys"]);
        var unnamed = await PublishModelAsync(Guid.NewGuid(), Guid.NewGuid(), ownerId, shared: true, ["keys"]);

        var models = await ReadAsync<List<ModelResponse>>(await factory.CreateClientFor().GetAsync("/models", Ct));

        models.Single(m => m.Id == named).ClassNames.ShouldBe(new Dictionary<string, string> { ["my-cup"] = "Моя чашка" });
        models.Single(m => m.Id == unnamed).ClassNames.ShouldBeEmpty();
    }

    [Fact]
    public async Task A_model_tells_its_name_purpose_author_and_what_it_finds()
    {
        var (id, ownerId) = (Guid.NewGuid(), Guid.NewGuid());
        var published = new ModelPublished
        {
            ModelId = id.ToString(),
            DatasetId = Guid.NewGuid().ToString(),
            OwnerId = ownerId.ToString(),
            Shared = true,
            Version = 2,
            OnnxKey = "m.onnx",
            Labels = { "cup", "plate" },
            Name = "Моя кухня",
            Purpose = "Kitchen",
            Author = "Олена",
            Evaluation = new ModelEvaluation
            {
                Threshold = 0.5,
                Photos = 12,
                Classes = { new ClassQuality { Label = "cup", Objects = 9, Found = 7, Named = 8 }, new ClassQuality { Label = "plate", Objects = 4 } },
            },
            PublishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
        };
        await DeliverAsync(published, id.ToString());
        var user = factory.CreateClientFor();

        var model = (await ReadAsync<List<ModelResponse>>(await user.GetAsync("/models", Ct))).Single(m => m.Id == id);

        (model.Title, model.Name, model.Purpose, model.Author, model.Mine).ShouldBe(("Моя кухня", "Моя кухня (v2)", "Kitchen", "Олена", false));
        model.Quality!.Photos.ShouldBe(12);
        model.Quality.Items.ShouldBe([new("cup", 9, 7, 8), new("plate", 4, 0, 0)]);
        (await ReadAsync<List<ModelResponse>>(await factory.CreateClientFor(ownerId).GetAsync("/models", Ct))).Single(m => m.Id == id).Mine.ShouldBeTrue();
        (await ReadAsync<PackageResponse>(await user.PostAsJsonAsync("/packages", new RequestPackage(id), Ct))).ModelName.ShouldBe("Моя кухня (v2)");

        // The owner took the model back for themselves; the news has no signature any more.
        (published.Shared, published.Author) = (false, "");
        await DeliverAsync(published, id.ToString());
        (await ReadAsync<List<ModelResponse>>(await factory.CreateClientFor(ownerId).GetAsync("/models", Ct))).Single(m => m.Id == id).Author.ShouldBeNull();
    }

    [Fact]
    public async Task A_model_published_before_models_had_names_is_called_by_its_classes()
    {
        var id = await PublishModelAsync("cup", "keys");

        var model = (await ReadAsync<List<ModelResponse>>(await factory.CreateClientFor().GetAsync("/models", Ct))).Single(m => m.Id == id);

        (model.Title, model.Name, model.Purpose, model.Author, model.Quality).ShouldBe(("", "cup, keys (v3)", "General", null, null));
    }

    [Fact]
    public async Task Class_names_go_together_with_their_dataset()
    {
        var datasetId = Guid.NewGuid();
        await ApproveDatasetAsync(datasetId, Guid.NewGuid(), ("my-cup", "Моя чашка"));

        await DeleteItemAsync(datasetId);

        await using var scope = factory.Services.CreateAsyncScope();
        (await scope.ServiceProvider.GetRequiredService<DevicesDb>().ClassNames.CountAsync(c => c.DatasetId == datasetId, Ct)).ShouldBe(0);
    }

    [Fact]
    public async Task Without_a_subscription_no_package_can_be_downloaded()
    {
        var ownerId = Guid.NewGuid();
        var owner = factory.CreateClientFor(ownerId);
        var package = await BuiltPackageAsync(owner, await PublishModelAsync());
        var (device, _) = await PairAsync(owner);
        factory.Entitlements.Expire(ownerId);

        (await owner.GetAsync($"/packages/{package.Id}/file", Ct)).StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);
        (await device.GetAsync($"/device/packages/{package.Id}/file", Ct)).StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);
        (await device.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent, "the device would try to download it again and again");
    }

    [Fact]
    public async Task A_package_whose_file_the_storage_has_lost_is_no_package()
    {
        var owner = factory.CreateClientFor(Guid.NewGuid());
        var package = await BuiltPackageAsync(owner, await PublishModelAsync());
        var (device, _) = await PairAsync(owner);
        factory.Files.Lose("device-packages", $"packages/{package.Id}.zip");

        (await device.GetAsync($"/device/packages/{package.Id}/file", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        (await device.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ReadAsync<List<PackageResponse>>(await owner.GetAsync("/packages", Ct))).ShouldHaveSingleItem().Status.ShouldBe("Removed");
    }

    private async Task<PackageResponse> BuiltPackageAsync(HttpClient owner, Guid modelId)
    {
        var package = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct));
        await BuildAsync(package.Id);
        return package;
    }

    /// <summary>What the packager does: puts the file into storage, then reports.</summary>
    private Task<InboxResult> BuildAsync(Guid package)
    {
        factory.Files.Put("device-packages", $"packages/{package}.zip", [1, 2, 3]);
        return DeliverAsync(new PackageBuilt { PackageId = package.ToString(), Bucket = "device-packages", Key = $"packages/{package}.zip", SizeBytes = 3, Sha256 = "abc", KeyId = "k1" }, package.ToString());
    }

    private bool HasFile(Guid package) => factory.Files.Contains("device-packages", $"packages/{package}.zip");

    private Task<InboxResult> DeleteItemAsync(Guid item) =>
        DeliverAsync(new DatasetDeleted { DatasetId = item.ToString(), OwnerId = Guid.NewGuid().ToString(), DeletedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, item.ToString());

    [Fact]
    public async Task Packages_with_photos_of_a_deleted_personal_item_are_deleted_too()
    {
        var ownerId = Guid.NewGuid();
        var owner = factory.CreateClientFor(ownerId);
        var (device, _) = await PairAsync(owner);
        var model = await PublishModelAsync("keys");
        var before = await BuiltPackageAsync(owner, model);
        var keys = await PersonalItemReadyAsync(ownerId, "мої ключі", "keys", DateTimeOffset.UtcNow);
        var withPhotos = await BuiltPackageAsync(owner, model);
        var beingBuilt = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(model), Ct));

        (await DeleteItemAsync(keys)).ShouldBe(InboxResult.Handled);
        await BuildAsync(beingBuilt.Id); // the packager had the photos already

        var listed = (await ReadAsync<List<PackageResponse>>(await owner.GetAsync("/packages", Ct))).ToDictionary(p => p.Id);
        (listed[before.Id].Status, listed[withPhotos.Id].Status, listed[beingBuilt.Id].Status).ShouldBe(("Ready", "Removed", "Removed"));
        (HasFile(before.Id), HasFile(withPhotos.Id), HasFile(beingBuilt.Id)).ShouldBe((true, false, false));
        (await owner.GetAsync($"/packages/{withPhotos.Id}/file", Ct)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ReadAsync<List<PersonalItemResponse>>(await owner.GetAsync("/personal-items", Ct))).ShouldBeEmpty();

        // The device does not go back to an older package: it keeps what it has until a new one is built.
        (await device.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var fresh = await BuiltPackageAsync(owner, model);
        (await ReadAsync<DevicePackageResponse>(await device.GetAsync("/device/package", Ct))).Package.Id.ShouldBe(fresh.Id);
    }

    [Fact]
    public async Task Taking_an_item_back_to_change_its_photos_keeps_the_packages()
    {
        var ownerId = Guid.NewGuid();
        var owner = factory.CreateClientFor(ownerId);
        var keys = await PersonalItemReadyAsync(ownerId, "мої ключі", "keys", DateTimeOffset.UtcNow.AddMinutes(-1));
        var package = await BuiltPackageAsync(owner, await PublishModelAsync("keys"));

        await DeliverAsync(new PersonalItemRemoved { ItemId = keys.ToString(), OwnerId = ownerId.ToString(), RemovedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, keys.ToString());

        (await ReadAsync<List<PackageResponse>>(await owner.GetAsync("/packages", Ct))).Single().Status.ShouldBe("Ready");
        HasFile(package.Id).ShouldBeTrue();
    }

    [Fact]
    public async Task Deleting_waits_while_storage_is_down()
    {
        var ownerId = Guid.NewGuid();
        var owner = factory.CreateClientFor(ownerId);
        var keys = await PersonalItemReadyAsync(ownerId, "мої ключі", "keys", DateTimeOffset.UtcNow);
        var package = await BuiltPackageAsync(owner, await PublishModelAsync("keys"));

        factory.Files.IsDown = true;
        try
        {
            await Should.ThrowAsync<HttpRequestException>(() => DeleteItemAsync(keys)); // an outage: the event waits
        }
        finally
        {
            factory.Files.IsDown = false;
        }

        (await ReadAsync<List<PackageResponse>>(await owner.GetAsync("/packages", Ct))).Single().Status.ShouldBe("Ready");
        await DeleteItemAsync(keys);
        HasFile(package.Id).ShouldBeFalse();
    }

    [Fact]
    public async Task Deleted_account_leaves_no_devices_settings_packages_or_items()
    {
        var (userId, strangerId) = (Guid.NewGuid(), Guid.NewGuid());
        var (user, stranger) = (factory.CreateClientFor(userId), factory.CreateClientFor(strangerId));
        var model = await PublishModelAsync(Guid.NewGuid(), userId, shared: true, "keys");
        var packages = new List<Guid>();
        foreach (var (person, id) in new[] { (user, userId), (stranger, strangerId) })
        {
            await person.PutAsJsonAsync("/config", DeviceSettings.Default with { Volume = 55 }, Json, Ct);
            await PersonalItemReadyAsync(id, "мої ключі", "keys", DateTimeOffset.UtcNow);
            await ApproveDatasetAsync(Guid.NewGuid(), id, ("my-cup", "Моя чашка"));
            packages.Add((await BuiltPackageAsync(person, model)).Id);
        }

        var (device, _) = await PairAsync(user);
        (await device.GetAsync($"/device/packages/{packages[0]}/file", Ct)).EnsureSuccessStatusCode();
        var beingBuilt = await ReadAsync<PackageResponse>(await user.PostAsJsonAsync("/packages", new RequestPackage(model), Ct));

        (await DeliverAsync(new UserDeleted { UserId = userId.ToString(), DeletedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) }, userId.ToString())).ShouldBe(InboxResult.Handled);
        await BuildAsync(beingBuilt.Id);

        (await device.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (HasFile(packages[0]), HasFile(beingBuilt.Id), HasFile(packages[1])).ShouldBe((false, false, true));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DevicesDb>();
        (await db.Packages.CountAsync(p => p.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.Deliveries.CountAsync(d => d.PackageId == packages[0], Ct)).ShouldBe(0);
        (await db.Devices.CountAsync(d => d.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.Configs.CountAsync(c => c.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.VisibleDevices.CountAsync(v => v.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.PersonalItems.CountAsync(i => i.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.Models.CountAsync(m => m.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.ClassNames.CountAsync(c => c.OwnerId == userId, Ct)).ShouldBe(0);
        (await db.ClassNames.CountAsync(c => c.OwnerId == strangerId, Ct)).ShouldBe(1);
        (await db.PersonalItems.CountAsync(i => i.OwnerId == strangerId, Ct)).ShouldBe(1);
        (await db.Configs.CountAsync(c => c.OwnerId == strangerId, Ct)).ShouldBe(1);
    }
}
