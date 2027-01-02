using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Contracts.Support.V1;
using SensePath.Messaging;
using SensePath.Support.Api.Endpoints;
using SensePath.Support.Infrastructure.Persistence;

namespace SensePath.Support.IntegrationTests;

public sealed class SupportApiTests(SupportApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<T>(Json, Ct))!;
    }

    private static async Task<string?> CodeAsync(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        return doc.RootElement.TryGetProperty("code", out var code) ? code.GetString() : null;
    }

    private static Task<HttpResponseMessage> OpenAsync(HttpClient client, string subject = "Device is silent", string text = "It stopped speaking.") =>
        client.PostAsJsonAsync("/tickets", new OpenTicketRequest(subject, text), Ct);

    [Fact]
    public async Task Anonymous_callers_are_rejected()
    {
        (await factory.CreateClient().GetAsync("/tickets", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"subject":null,"text":"Help"}""")]
    [InlineData("""{"subject":"Help","text":"\u0000"}""")]
    public async Task A_missing_or_broken_text_is_refused(string body)
    {
        using var content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");

        (await factory.CreateClientFor().PostAsync("/tickets", content, Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("POST", "/tickets", "{bad json")]
    [InlineData("POST", "/tickets", "")]
    public async Task A_body_that_cannot_be_read_gets_a_400_with_an_explanation(string method, string path, string body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Parse(method), path) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };

        var response = await factory.CreateClientFor().SendAsync(request, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType.ShouldNotBeNull().MediaType.ShouldBe("application/problem+json");
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidRequest");
    }

    [Fact]
    public async Task A_user_opens_a_ticket_and_sees_it_in_their_list()
    {
        var user = factory.CreateClientFor();

        var created = await ReadAsync<TicketResponse>(await OpenAsync(user));
        created.Status.ShouldBe("open");
        created.Messages.Count.ShouldBe(1);
        created.Messages[0].AuthorName.ShouldBe("Test User");

        var mine = await ReadAsync<List<TicketSummaryResponse>>(await user.GetAsync("/tickets", Ct));
        mine.ShouldContain(t => t.Id == created.Id && t.MessageCount == 1);
    }

    [Fact]
    public async Task An_invalid_subject_is_a_bad_request_with_a_code()
    {
        var response = await OpenAsync(factory.CreateClientFor(), subject: " ");

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await CodeAsync(response)).ShouldBe("InvalidSubject");
    }

    [Fact]
    public async Task Another_user_cannot_see_or_answer_a_ticket()
    {
        var created = await ReadAsync<TicketResponse>(await OpenAsync(factory.CreateClientFor()));
        var stranger = factory.CreateClientFor();

        (await stranger.GetAsync($"/tickets/{created.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await stranger.PostAsJsonAsync($"/tickets/{created.Id}/messages", new ReplyRequest("hi"), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await stranger.PostAsync($"/tickets/{created.Id}/close", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Staff_see_the_queue_answer_and_the_owner_reopens_by_replying()
    {
        var owner = factory.CreateClientFor();
        var created = await ReadAsync<TicketResponse>(await OpenAsync(owner));
        var staff = factory.CreateClientFor(roles: "support");

        var queue = await ReadAsync<List<StaffTicketResponse>>(await staff.GetAsync("/staff/tickets", Ct));
        queue.ShouldContain(t => t.Ticket.Id == created.Id && t.LastText == "It stopped speaking." && t.AssigneeId == null);

        var answered = await ReadAsync<TicketResponse>(await staff.PostAsJsonAsync($"/tickets/{created.Id}/messages", new ReplyRequest("Please restart it."), Ct));
        answered.Status.ShouldBe("answered");
        answered.Messages[^1].FromStaff.ShouldBeTrue();

        var closed = await ReadAsync<TicketResponse>(await owner.PostAsync($"/tickets/{created.Id}/close", null, Ct));
        closed.Status.ShouldBe("closed");

        var reopened = await ReadAsync<TicketResponse>(await owner.PostAsJsonAsync($"/tickets/{created.Id}/messages", new ReplyRequest("Broken again."), Ct));
        reopened.Status.ShouldBe("open");
        reopened.Messages.Count.ShouldBe(3);
    }

    [Fact]
    public async Task An_answer_of_the_team_is_announced_so_that_the_person_gets_a_letter()
    {
        var ownerId = Guid.NewGuid();
        var created = await ReadAsync<TicketResponse>(await OpenAsync(factory.CreateClientFor(ownerId)));

        (await factory.CreateClientFor(roles: "support").PostAsJsonAsync($"/tickets/{created.Id}/messages", new ReplyRequest("Please restart it."), Ct)).EnsureSuccessStatusCode();

        var answered = (await AnnouncedAsync(created.Id)).ShouldHaveSingleItem();
        answered.TicketId.ShouldBe(created.Id.ToString());
        answered.OwnerId.ShouldBe(ownerId.ToString());
        answered.Subject.ShouldBe("Device is silent");
        answered.Answer.ShouldBe("Please restart it.");
        answered.AnsweredAt.ToDateTimeOffset().ShouldBe(DateTimeOffset.UtcNow, TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task Words_of_the_person_and_notes_of_the_team_are_not_announced()
    {
        var owner = factory.CreateClientFor();
        var created = await ReadAsync<TicketResponse>(await OpenAsync(owner));
        var staff = factory.CreateClientFor(roles: "support");

        (await owner.PostAsJsonAsync($"/tickets/{created.Id}/messages", new ReplyRequest("Still silent."), Ct)).EnsureSuccessStatusCode();
        (await staff.PostAsJsonAsync($"/staff/tickets/{created.Id}/notes", new ReplyRequest("Third time this week."), Ct)).EnsureSuccessStatusCode();
        (await staff.PostAsJsonAsync($"/staff/tickets/{created.Id}/ask-admin", new ReplyRequest("What do we do?"), Ct)).EnsureSuccessStatusCode();

        (await AnnouncedAsync(created.Id)).ShouldBeEmpty();
    }

    private async Task<List<TicketAnswered>> AnnouncedAsync(Guid ticketId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var rows = await scope.ServiceProvider.GetRequiredService<SupportDb>().Set<OutboxMessage>()
            .Where(m => m.Topic == "support.ticket-events" && m.Key == ticketId.ToString())
            .ToListAsync(Ct);
        return [.. rows.Select(r => EventEnvelope.Parser.ParseFrom(r.Payload).Payload.Unpack<TicketAnswered>())];
    }

    [Fact]
    public async Task Staff_cannot_reply_to_a_closed_ticket()
    {
        var owner = factory.CreateClientFor();
        var created = await ReadAsync<TicketResponse>(await OpenAsync(owner));
        await owner.PostAsync($"/tickets/{created.Id}/close", null, Ct);

        var response = await factory.CreateClientFor(roles: "support").PostAsJsonAsync($"/tickets/{created.Id}/messages", new ReplyRequest("ok"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CodeAsync(response)).ShouldBe("TicketClosed");
    }

    [Fact]
    public async Task The_queue_and_stats_are_for_staff_only()
    {
        var user = factory.CreateClientFor();

        (await user.GetAsync("/staff/tickets", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await user.GetAsync("/staff/stats", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Stats_count_tickets_by_status()
    {
        var staff = factory.CreateClientFor(roles: "support");
        var before = await ReadAsync<SupportStatsResponse>(await staff.GetAsync("/staff/stats", Ct));

        await OpenAsync(factory.CreateClientFor());

        var after = await ReadAsync<SupportStatsResponse>(await staff.GetAsync("/staff/stats", Ct));
        after.Open.ShouldBe(before.Open + 1);
        after.Total.ShouldBe(before.Total + 1);
    }

    [Fact]
    public async Task A_deleted_account_takes_its_tickets_and_its_name_along()
    {
        var (userId, staffId) = (Guid.NewGuid(), Guid.NewGuid());
        var user = factory.CreateClientFor(userId);
        var staff = factory.CreateClientFor(staffId, "support");
        var stranger = factory.CreateClientFor();
        var gone = await ReadAsync<TicketResponse>(await OpenAsync(user));
        var kept = await ReadAsync<TicketResponse>(await OpenAsync(stranger));
        (await staff.PostAsJsonAsync($"/tickets/{kept.Id}/messages", new ReplyRequest("Restart it."), Ct)).EnsureSuccessStatusCode();

        await DeleteAsync(userId);
        await DeleteAsync(staffId);

        (await factory.CreateClientFor(roles: "support").GetAsync($"/tickets/{gone.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await OpenAsync(user)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized, "the token of the account lives a little longer");
        var messages = (await ReadAsync<TicketResponse>(await stranger.GetAsync($"/tickets/{kept.Id}", Ct))).Messages;
        messages.Select(m => (m.Text, m.AuthorName)).ShouldBe([("It stopped speaking.", "Test User"), ("Restart it.", string.Empty)]);
    }

    private async Task DeleteAsync(Guid userId)
    {
        var envelope = new EventEnvelope
        {
            EventId = Guid.NewGuid().ToString(),
            EventType = UserDeleted.Descriptor.FullName,
            AggregateId = userId.ToString(),
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(new UserDeleted { UserId = userId.ToString() }),
        }.ToByteArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var processor = new InboxProcessor<SupportDb>(
            scope.ServiceProvider.GetRequiredService<SupportDb>(),
            scope.ServiceProvider,
            scope.ServiceProvider.GetRequiredService<EventHandlerRegistry>(),
            "support",
            TimeProvider.System);
        (await processor.ProcessAsync(envelope, Ct)).ShouldBe(InboxResult.Handled);
    }
}
