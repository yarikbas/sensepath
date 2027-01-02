using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Devices.Api.Endpoints;
using SensePath.Devices.Application;
using SensePath.Devices.Infrastructure.Persistence;

namespace SensePath.Devices.IntegrationTests;

public sealed class VisibleDevicesApiTests(DevicesApiFactory factory)
{
    private static int _networks;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Tests share the database, so each has a home of its own.</summary>
    private readonly string _home = $"203.0.113.{Interlocked.Increment(ref _networks)}";

    private static HttpClient From(string address, HttpClient client)
    {
        client.DefaultRequestHeaders.Add("X-Forwarded-For", address);
        return client;
    }

    private HttpClient Person(Guid? id = null) => From(_home, factory.CreateClientFor(id));

    private HttpClient Wearable(string? token = null)
    {
        var client = From(_home, factory.CreateClient());
        client.DefaultRequestHeaders.Authorization = token is null ? null : new AuthenticationHeaderValue("Device", token);
        return client;
    }

    private async Task<ShowResponse> ShowAsync(string? currentToken = null, string name = "SensePath")
    {
        var response = await Wearable(currentToken).PostAsJsonAsync("/device/visible", new ShowRequest(name), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<ShowResponse>(Ct))!;
    }

    private async Task<ShownResponse> ShownAsync(string token) => (await Wearable(token).GetFromJsonAsync<ShownResponse>("/device/visible", Ct))!;

    private static async Task<List<VisibleDeviceResponse>> SeenByAsync(HttpClient person) =>
        (await person.GetFromJsonAsync<List<VisibleDeviceResponse>>("/visible-devices", Ct))!;

    private static Task<HttpResponseMessage> TakeAsync(HttpClient person, Guid id) => person.PostAsync($"/visible-devices/{id}/pair", null, Ct);

    private async Task<string> PairedAsync(HttpClient person)
    {
        var shown = await ShowAsync();
        (await TakeAsync(person, (await SeenByAsync(person)).Single().Id)).StatusCode.ShouldBe(HttpStatusCode.Created);
        return shown.Token;
    }

    [Fact]
    public async Task A_person_in_the_same_network_sees_the_device_and_pairs_it_without_a_code()
    {
        var ownerId = Guid.NewGuid();
        var person = Person(ownerId);
        (await SeenByAsync(person)).ShouldBeEmpty();

        var shown = await ShowAsync();
        (await ShownAsync(shown.Token)).State.ShouldBe("visible");
        (await Wearable(shown.Token).GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        var seen = (await SeenByAsync(person)).Single();
        seen.Name.ShouldBe("SensePath");

        var taken = await TakeAsync(person, seen.Id);

        taken.StatusCode.ShouldBe(HttpStatusCode.Created);
        var device = (await taken.Content.ReadFromJsonAsync<DeviceResponse>(Ct))!;
        (await ShownAsync(shown.Token)).ShouldBe(new ShownResponse("paired", device.Id, ownerId));
        (await Wearable(shown.Token).GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await person.GetFromJsonAsync<List<DeviceResponse>>("/devices", Ct))!.Single().Id.ShouldBe(device.Id);
        (await SeenByAsync(person)).ShouldBeEmpty();
    }

    [Fact]
    public async Task Nobody_from_another_network_sees_or_takes_it()
    {
        await ShowAsync();
        var id = (await SeenByAsync(Person())).Single().Id;
        var stranger = From("198.51.100.20", factory.CreateClientFor());

        (await SeenByAsync(stranger)).ShouldBeEmpty();
        (await TakeAsync(stranger, id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Only_people_who_use_a_device_see_it()
    {
        await ShowAsync();

        (await Wearable().GetAsync("/visible-devices", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await From(_home, factory.CreateClientFor(null, "helper")).GetAsync("/visible-devices", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Of_two_people_who_take_it_at_the_same_moment_one_gets_it()
    {
        await ShowAsync();
        var people = Enumerable.Range(0, 5).Select(_ => Person()).ToList();
        var id = (await SeenByAsync(people[0])).Single().Id;

        var answers = await Task.WhenAll(people.Select(p => TakeAsync(p, id)));

        answers.Count(a => a.StatusCode == HttpStatusCode.Created).ShouldBe(1);
        answers.Count(a => a.StatusCode == HttpStatusCode.NotFound).ShouldBe(4);
    }

    [Fact]
    public async Task Whoever_read_the_device_before_somebody_else_took_it_does_not_get_it()
    {
        await ShowAsync();
        var first = Person();
        var id = (await SeenByAsync(first)).Single().Id;
        await using var scope = factory.Services.CreateAsyncScope();
        var store = scope.ServiceProvider.GetRequiredService<IDevicesStore>();
        var read = (await store.FindVisibleDeviceAsync(id, Ct))!;
        (await TakeAsync(first, id)).StatusCode.ShouldBe(HttpStatusCode.Created);

        store.Add(read.Take(Guid.NewGuid(), DateTimeOffset.UtcNow));

        (await store.TrySaveAsync(Ct)).ShouldBeFalse();
    }

    [Fact]
    public async Task Two_devices_in_one_network_have_different_names()
    {
        (await ShowAsync()).Name.ShouldBe("SensePath");
        (await ShowAsync()).Name.ShouldBe("SensePath 2");

        (await SeenByAsync(Person())).Select(d => d.Name).ShouldBe(["SensePath", "SensePath 2"]);
    }

    [Fact]
    public async Task A_device_that_is_paired_again_leaves_its_old_owner()
    {
        var before = Person();
        var oldToken = await PairedAsync(before);

        var shown = await ShowAsync(oldToken);
        (await Wearable(oldToken).GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent); // until somebody takes it
        var after = Person();
        (await TakeAsync(after, (await SeenByAsync(after)).Single().Id)).StatusCode.ShouldBe(HttpStatusCode.Created);

        (await Wearable(oldToken).GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await Wearable(shown.Token).GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await before.GetFromJsonAsync<List<DeviceResponse>>("/devices", Ct))!.Single().Revoked.ShouldBeTrue();
    }

    [Fact]
    public async Task A_device_can_hide_again_but_not_from_the_one_who_has_taken_it()
    {
        var hidden = await ShowAsync();
        (await Wearable(hidden.Token).DeleteAsync("/device/visible", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        var person = Person();
        (await SeenByAsync(person)).ShouldBeEmpty();
        (await ShownAsync(hidden.Token)).State.ShouldBe("expired");

        var taken = await PairedAsync(person);
        var answer = await Wearable(taken).DeleteAsync("/device/visible", Ct);

        (await answer.Content.ReadFromJsonAsync<ShownResponse>(Ct))!.State.ShouldBe("paired");
        (await Wearable(taken).GetAsync("/device/package", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task After_a_few_minutes_nobody_sees_it_and_later_its_address_is_forgotten()
    {
        var shown = await ShowAsync();
        var person = Person();
        var id = (await SeenByAsync(person)).Single().Id;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DevicesDb>();
        Task<int> EndedAsync(TimeSpan ago) =>
            db.VisibleDevices.Where(v => v.Id == id).ExecuteUpdateAsync(v => v.SetProperty(x => x.VisibleUntil, DateTimeOffset.UtcNow - ago), Ct);
        Task ForgetAsync() => scope.ServiceProvider.GetRequiredService<DevicesService>().ForgetVisibleAsync(Ct);

        await EndedAsync(TimeSpan.FromMinutes(1));

        (await SeenByAsync(person)).ShouldBeEmpty();
        (await TakeAsync(person, id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await ShownAsync(shown.Token)).State.ShouldBe("expired");
        await ForgetAsync();
        (await db.VisibleDevices.CountAsync(v => v.Id == id, Ct)).ShouldBe(1);

        await EndedAsync(TimeSpan.FromHours(2));
        await ForgetAsync();
        (await db.VisibleDevices.CountAsync(v => v.Id == id, Ct)).ShouldBe(0);
    }

    [Fact]
    public async Task A_device_needs_a_name_and_cannot_fill_the_list()
    {
        (await Wearable().PostAsJsonAsync("/device/visible", new ShowRequest(" "), Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        await using var strict = factory.WithWebHostBuilder(b => b.UseSetting("Pairing:AttemptsPerMinute", "1"));
        var wearable = From(_home, strict.CreateClient());
        (await wearable.PostAsJsonAsync("/device/visible", new ShowRequest("a"), Ct)).StatusCode.ShouldBe(HttpStatusCode.Created);
        (await wearable.PostAsJsonAsync("/device/visible", new ShowRequest("a"), Ct)).StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        (await wearable.GetAsync("/device/visible", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }
}
