using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Devices.V1;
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

    private async Task<Guid> PublishModelAsync(Guid id, Guid ownerId, bool shared, params string[] labels)
    {
        var published = new ModelPublished
        {
            ModelId = id.ToString(),
            DatasetId = Guid.NewGuid().ToString(),
            OwnerId = ownerId.ToString(),
            Shared = shared,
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
        var code = await ReadAsync<PairingCodeResponse>(await owner.PostAsync("/pairing-codes", null, Ct));
        var paired = await factory.CreateClient().PostAsJsonAsync("/device/pair", new PairRequest(code.Code, name), Ct);
        paired.StatusCode.ShouldBe(HttpStatusCode.OK);
        var result = await ReadAsync<PairResponse>(paired);
        var device = factory.CreateClient();
        device.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Device", result.Token);
        return (device, result.DeviceId);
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
    public async Task Wrong_or_reused_codes_and_bad_tokens_are_refused()
    {
        var owner = factory.CreateClientFor();
        var code = await ReadAsync<PairingCodeResponse>(await owner.PostAsync("/pairing-codes", null, Ct));
        code.Code.Length.ShouldBe(6);
        var anonymous = factory.CreateClient();

        (await anonymous.PostAsJsonAsync("/device/pair", new PairRequest(code.Code, "Один"), Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        var reused = await anonymous.PostAsJsonAsync("/device/pair", new PairRequest(code.Code, "Другий"), Ct);
        reused.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await reused.Content.ReadAsStringAsync(Ct)).ShouldContain("PairingCodeInvalid");

        anonymous.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Device", "not-a-token");
        (await anonymous.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Pairing_attempts_are_counted_for_each_real_address_the_gateway_reports()
    {
        await using var strict = factory.WithWebHostBuilder(b => b.UseSetting("Pairing:AttemptsPerMinute", "2"));
        async Task<HttpStatusCode> GuessFrom(string address)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/device/pair") { Content = JsonContent.Create(new PairRequest("000000", "x")) };
            request.Headers.Add("X-Forwarded-For", address);
            return (await strict.CreateClient().SendAsync(request, Ct)).StatusCode;
        }

        (await GuessFrom("203.0.113.10")).ShouldBe(HttpStatusCode.BadRequest);
        (await GuessFrom("203.0.113.10")).ShouldBe(HttpStatusCode.BadRequest);
        (await GuessFrom("203.0.113.10")).ShouldBe(HttpStatusCode.TooManyRequests);
        (await GuessFrom("198.51.100.20")).ShouldBe(HttpStatusCode.BadRequest);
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
    [InlineData("/device/pair", "{}")]
    [InlineData("/device/pair", """{"code":null,"name":null}""")]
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
        var ready = new SensePath.Contracts.Catalog.V1.PersonalItemReady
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
        await DeliverAsync(new SensePath.Contracts.Catalog.V1.PersonalItemRemoved { ItemId = cup.ToString(), OwnerId = ownerId.ToString(), RemovedAt = Timestamp.FromDateTimeOffset(now) }, cup.ToString());

        // An older event that arrives late does not bring back an old name.
        await PersonalItemReadyAsync(ownerId, "старі ключі", "keys", now.AddMinutes(-5), keys);

        var items = await ReadAsync<List<PersonalItemResponse>>(await owner.GetAsync("/personal-items", Ct));
        items.Select(i => i.Name).Order().ShouldBe(["мій гаманець", "мої ключі"]);

        var package = await ReadAsync<PackageResponse>(await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct));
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
        factory.Entitlements.Expire(ownerId);

        var save = await owner.PutAsJsonAsync("/config", DeviceSettings.Default with { Volume = 30 }, Json, Ct);
        save.StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);
        (await save.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("code").GetString().ShouldBe("SubscriptionRequired");
        (await owner.PostAsJsonAsync("/packages", new RequestPackage(modelId), Ct)).StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);

        (await owner.GetAsync("/config", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await device.GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }
}
