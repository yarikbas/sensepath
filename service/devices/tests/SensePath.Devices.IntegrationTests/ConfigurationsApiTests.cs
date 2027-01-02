using System.Net;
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
using SensePath.Contracts.Training.V1;
using SensePath.Devices.Api.Endpoints;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;
using SensePath.Devices.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Devices.IntegrationTests;

public sealed class ConfigurationsApiTests(DevicesApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) } };

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly Guid _ownerId = Guid.NewGuid();

    private HttpClient Owner => factory.CreateClientFor(_ownerId);

    private async Task DeliverAsync(IMessage payload)
    {
        var envelope = new EventEnvelope
        {
            EventId = Guid.NewGuid().ToString(),
            EventType = payload.Descriptor.FullName,
            AggregateId = "x",
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(payload),
        }.ToByteArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var services = scope.ServiceProvider;
        var processor = new InboxProcessor<DevicesDb>(services.GetRequiredService<DevicesDb>(), services, services.GetRequiredService<EventHandlerRegistry>(), "devices", TimeProvider.System);
        (await processor.ProcessAsync(envelope, Ct)).ShouldBe(InboxResult.Handled);
    }

    private async Task<List<T>> OutboxAsync<T>(string topic, Guid key)
        where T : IMessage<T>, new()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var rows = await scope.ServiceProvider.GetRequiredService<DevicesDb>().Set<OutboxMessage>().Where(m => m.Topic == topic && m.Key == key.ToString()).ToListAsync(Ct);
        return [.. rows.Select(r => EventEnvelope.Parser.ParseFrom(r.Payload).Payload.Unpack<T>())];
    }

    private async Task<Guid> PublishModelAsync(params string[] labels)
    {
        var id = Guid.NewGuid();
        await DeliverAsync(new ModelPublished
        {
            ModelId = id.ToString(),
            DatasetId = Guid.NewGuid().ToString(),
            OwnerId = Guid.NewGuid().ToString(),
            Shared = true,
            Version = 1,
            OnnxKey = "m.onnx",
            Name = "Речі вдома",
            Labels = { labels },
            PublishedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
        });
        return id;
    }

    private async Task<Guid> OwnThingAsync(string name, string classKey)
    {
        var id = Guid.NewGuid();
        await DeliverAsync(new PersonalItemReady
        {
            ItemId = id.ToString(),
            OwnerId = _ownerId.ToString(),
            Name = name,
            ClassKey = classKey,
            Bucket = "datasets",
            PhotoKeys = { "1.jpg", "2.jpg", "3.jpg" },
            ReadyAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
        });
        return id;
    }

    private static async Task<ConfigurationResponse> ReadAsync(HttpResponseMessage response)
    {
        response.IsSuccessStatusCode.ShouldBeTrue(await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<ConfigurationResponse>(Ct))!;
    }

    private async Task<ConfigurationResponse> CreateAsync(SaveConfiguration request) => await ReadAsync(await Owner.PostAsJsonAsync("/configurations", request, Ct));

    private async Task<List<ConfigurationResponse>> ListAsync() => (await Owner.GetFromJsonAsync<List<ConfigurationResponse>>("/configurations", Ct))!;

    private static async Task<string?> CodeAsync(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("code").GetString();

    [Fact]
    public async Task A_person_keeps_several_named_configurations()
    {
        var model = await PublishModelAsync("keys", "cup");
        var home = await CreateAsync(new("Дім", model, ["keys", "cup"], []));
        var work = await CreateAsync(new("Робота", model, ["cup"], []));
        (home.Name, home.ModelId, home.ModelName, home.Revision, home.Training).ShouldBe(("Дім", model, "Речі вдома (v1)", 1, null));

        var changed = await ReadAsync(await Owner.PutAsJsonAsync($"/configurations/{work.Id}", new SaveConfiguration("Офіс", model, ["keys"], []), Ct));
        (changed.Name, changed.Revision).ShouldBe(("Офіс", 2));
        changed.Things.ShouldBe(["keys"]);
        (await ListAsync()).Select(c => c.Name).ShouldBe(["Дім", "Офіс"]);

        (await Owner.DeleteAsync($"/configurations/{home.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ListAsync()).Select(c => c.Name).ShouldBe(["Офіс"]);
    }

    [Fact]
    public async Task Two_configurations_of_one_person_have_different_names()
    {
        var model = await PublishModelAsync("keys");
        await CreateAsync(new("Дім", model, ["keys"], []));

        var same = await Owner.PostAsJsonAsync("/configurations", new SaveConfiguration("дім ", model, ["keys"], []), Ct);

        same.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CodeAsync(same)).ShouldBe("ConfigurationNameTaken");
        var work = await CreateAsync(new("Робота", model, ["keys"], []));
        (await Owner.PutAsJsonAsync($"/configurations/{work.Id}", new SaveConfiguration("ДІМ", model, ["keys"], []), Ct)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await Owner.PutAsJsonAsync($"/configurations/{work.Id}", new SaveConfiguration("робота", model, ["keys"], []), Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Two_presses_of_the_same_button_make_one_configuration()
    {
        var model = await PublishModelAsync("keys");

        var answers = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Owner.PostAsJsonAsync("/configurations", new SaveConfiguration("Дім", model, ["keys"], []), Ct)));

        answers.Count(a => a.StatusCode == HttpStatusCode.Created).ShouldBe(1);
        answers.Count(a => a.StatusCode == HttpStatusCode.Conflict).ShouldBe(3);
        (await ListAsync()).ShouldHaveSingleItem();
    }

    [Fact]
    public async Task What_was_changed_in_another_window_is_not_lost()
    {
        var model = await PublishModelAsync("keys", "cup");
        var home = await CreateAsync(new("Дім", model, ["keys"], []));
        var first = await ReadAsync(await Owner.PutAsJsonAsync($"/configurations/{home.Id}", new SaveConfiguration("Дім", model, ["keys", "cup"], [], home.UpdatedAt), Ct));

        var late = await Owner.PutAsJsonAsync($"/configurations/{home.Id}", new SaveConfiguration("Хата", model, ["keys"], [], home.UpdatedAt), Ct);

        late.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CodeAsync(late)).ShouldBe("ConfigurationChanged");
        (await ReadAsync(await Owner.PutAsJsonAsync($"/configurations/{home.Id}", new SaveConfiguration("Хата", model, ["keys", "cup"], [], first.UpdatedAt), Ct))).Name.ShouldBe("Хата");
    }

    [Fact]
    public async Task Things_of_other_people_cannot_be_taken()
    {
        var model = await PublishModelAsync("keys");
        var keys = await OwnThingAsync("мої ключі", "keys");

        var stranger = factory.CreateClientFor();
        var refused = await stranger.PostAsJsonAsync("/configurations", new SaveConfiguration("Дім", model, ["keys"], [new(keys, "keys")]), Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await stranger.GetFromJsonAsync<List<ConfigurationResponse>>("/configurations", Ct))!.ShouldBeEmpty();
    }

    [Fact]
    public async Task A_wanted_thing_that_the_catalogue_has_now_is_a_thing_of_the_catalogue_here_too()
    {
        var wanted = Guid.NewGuid();
        var home = await CreateAsync(new("Дім", await PublishModelAsync("keys", "broom"), ["keys"], [new(wanted, "vinyk")]));
        home.Unknown.ShouldBe(["vinyk"]);

        await DeliverAsync(new WantedThingCollected { ItemId = wanted.ToString(), OwnerId = _ownerId.ToString(), ClassKey = "broom", CollectedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) });

        var now = (await ListAsync()).ShouldHaveSingleItem();
        now.Things.ShouldBe(["keys", "broom"]);
        now.Items.ShouldBeEmpty();
        now.Unknown.ShouldBeEmpty();
        now.Revision.ShouldBe(2);
    }

    [Fact]
    public async Task Nobody_else_sees_changes_or_loads_it()
    {
        var model = await PublishModelAsync("keys");
        var home = await CreateAsync(new("Дім", model, ["keys"], []));
        var stranger = factory.CreateClientFor();

        (await stranger.GetFromJsonAsync<List<ConfigurationResponse>>("/configurations", Ct))!.ShouldBeEmpty();
        (await stranger.PutAsJsonAsync($"/configurations/{home.Id}", new SaveConfiguration("Моя", model, ["keys"], []), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await stranger.DeleteAsync($"/configurations/{home.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await stranger.PostAsJsonAsync("/packages", new RequestPackage(ConfigurationId: home.Id), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await factory.CreateClientFor(null, "helper").GetAsync("/configurations", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task It_needs_a_known_model_and_a_subscription()
    {
        (await Owner.PostAsJsonAsync("/configurations", new SaveConfiguration("Дім", Guid.NewGuid(), ["keys"], []), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        factory.Entitlements.Expire(_ownerId);
        var refused = await Owner.PostAsJsonAsync("/configurations", new SaveConfiguration("Дім", await PublishModelAsync("keys"), ["keys"], []), Ct);
        refused.StatusCode.ShouldBe(HttpStatusCode.PaymentRequired);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"name":"Дім","things":null,"items":null}""")]
    public async Task A_request_with_missing_fields_is_refused(string body)
    {
        using var content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");

        (await Owner.PostAsync("/configurations", content, Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task The_device_gets_the_things_of_the_configuration_and_only_its_own_things()
    {
        var model = await PublishModelAsync("keys", "cup", "bottle");
        var (keys, ring) = (await OwnThingAsync("мої ключі", "keys"), await OwnThingAsync("бабусина каблучка", "grandma-ring"));
        await OwnThingAsync("моя чашка", "cup");
        (await Owner.PutAsJsonAsync("/config", DeviceSettings.Default with { Volume = 35 }, Json, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        var home = await CreateAsync(new("Дім", model, ["bottle"], [new(keys, "keys"), new(ring, "grandma-ring")]));

        var requested = await Owner.PostAsJsonAsync("/packages", new RequestPackage(ConfigurationId: home.Id), Ct);

        requested.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        var package = (await requested.Content.ReadFromJsonAsync<PackageResponse>(Ct))!;
        (package.ConfigurationId, package.ConfigurationName, package.ConfigurationRevision).ShouldBe((home.Id, "Дім", 1));
        package.PersonalItems.Select(i => i.Id).ShouldBe([keys]);
        var sent = (await OutboxAsync<PackageRequested>("devices.package-requested", package.Id)).Single();
        sent.PersonalItems.Select(i => i.Name).ShouldBe(["мої ключі"]);
        var settings = JsonDocument.Parse(sent.ConfigJson).RootElement;
        settings.GetProperty("volume").GetInt32().ShouldBe(35);
        settings.GetProperty("activeClasses").EnumerateArray().Select(c => c.GetString()).ShouldBe(["bottle", "keys"]);

        // The chosen settings stay as they are: the classes belong to the configuration.
        (await Owner.GetFromJsonAsync<JsonElement>("/config", Ct)).GetProperty("settings").GetProperty("activeClasses").GetArrayLength().ShouldBe(0);
    }

    [Fact]
    public async Task A_package_needs_a_model_or_a_configuration()
    {
        (await Owner.PostAsJsonAsync("/packages", new RequestPackage(), Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Nothing_is_sent_to_the_device_while_the_model_knows_none_of_the_things()
    {
        var home = await CreateAsync(new("Дім", await PublishModelAsync("keys"), ["umbrella"], []));

        var refused = await Owner.PostAsJsonAsync("/packages", new RequestPackage(ConfigurationId: home.Id), Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CodeAsync(refused)).ShouldBe("NothingKnown");
    }

    private async Task FinishTrainingAsync(TimeSpan later)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var services = scope.ServiceProvider;
        await new ConfigurationsService(
            services.GetRequiredService<IDevicesStore>(), services.GetRequiredService<IModelTrainer>(), services.GetRequiredService<IDeviceEvents>(), services.GetRequiredService<IEntitlements>(), new Later(later))
            .FinishTrainingsAsync(Ct);
    }

    private sealed class Later(TimeSpan by) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => base.GetUtcNow() + by;
    }

    [Fact]
    public async Task What_the_model_does_not_know_it_learns_in_the_cloud_which_only_pretends_for_now()
    {
        var home = await CreateAsync(new("Дім", await PublishModelAsync("keys"), ["keys", "umbrella"], []));
        home.Training.ShouldNotBeNull();
        home.Training.Things.ShouldBe(["umbrella"]);
        home.Training.FinishedAt.ShouldBeNull();
        home.Training.Demo.ShouldBeTrue();
        home.Training.ExpectedAt.ShouldBeInRange(DateTimeOffset.UtcNow, DateTimeOffset.UtcNow.AddMinutes(10));

        await FinishTrainingAsync(TimeSpan.Zero);
        (await ListAsync()).Single().Training!.FinishedAt.ShouldBeNull();
        await FinishTrainingAsync(TimeSpan.FromMinutes(10));
        await FinishTrainingAsync(TimeSpan.FromMinutes(20));

        var learned = (await ListAsync()).Single();
        learned.Training!.FinishedAt.ShouldNotBeNull();
        learned.Unknown.ShouldBe(["umbrella"], "it only pretended to learn");
        var news = (await OutboxAsync<ConfigurationTrained>("devices.configuration-events", home.Id)).ShouldHaveSingleItem();
        (news.OwnerId, news.Name, news.Demo).ShouldBe((_ownerId.ToString(), "Дім", true));
    }

    [Fact]
    public async Task A_deleted_own_thing_leaves_every_configuration_and_an_account_takes_them_with_it()
    {
        var model = await PublishModelAsync("keys", "cup");
        var keys = await OwnThingAsync("мої ключі", "keys");
        await CreateAsync(new("Дім", model, ["cup"], [new(keys, "keys")]));
        await CreateAsync(new("Робота", model, ["cup"], []));

        await DeliverAsync(new DatasetDeleted { DatasetId = keys.ToString(), OwnerId = _ownerId.ToString(), DeletedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) });

        var left = await ListAsync();
        left.ShouldAllBe(c => c.Items.Count == 0);
        left.Select(c => c.Revision).ShouldBe([2, 1]);

        await DeliverAsync(new UserDeleted { UserId = _ownerId.ToString(), DeletedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) });
        (await Owner.GetAsync("/configurations", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DevicesDb>();
        (await db.Configurations.AnyAsync(c => c.OwnerId == _ownerId, Ct)).ShouldBeFalse();

        // What was on its way about the person comes after.
        await OwnThingAsync("мої ключі", "keys");
        await DeliverAsync(new DatasetReady { DatasetId = Guid.NewGuid().ToString(), OwnerId = _ownerId.ToString(), ApprovedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow) });
        (await db.PersonalItems.AnyAsync(i => i.OwnerId == _ownerId, Ct)).ShouldBeFalse();
        (await db.ClassNames.AnyAsync(n => n.OwnerId == _ownerId, Ct)).ShouldBeFalse();
    }
}
