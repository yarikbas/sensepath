using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Identity.V1;
using SensePath.Support.Api.Endpoints;
using SensePath.Support.Domain;
using SensePath.Support.Infrastructure.Persistence;

namespace SensePath.Support.IntegrationTests;

/// <summary>How the support team shares the tickets, and what admins and owners see of that.</summary>
public sealed class TeamApiTests(SupportApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<T>(Json, Ct))!;
    }

    private static async Task ShouldRefuseAsync(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        response.StatusCode.ShouldBe(status);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        doc.RootElement.GetProperty("code").GetString().ShouldBe(code);
    }

    private static async Task<TicketResponse> OpenAsync(HttpClient owner, string subject = "Silent", bool urgent = false) =>
        await ReadAsync<TicketResponse>(await owner.PostAsJsonAsync("/tickets", new OpenTicketRequest(subject, "It stopped speaking.", urgent), Ct));

    private static Task<HttpResponseMessage> StaffAsync(HttpClient staff, Guid ticket, string what, object? body = null) =>
        staff.PostAsJsonAsync($"/staff/tickets/{ticket}/{what}", body ?? new { }, Ct);

    private static async Task<List<StaffTicketResponse>> ListAsync(HttpClient staff, string path = "/staff/tickets") =>
        await ReadAsync<List<StaffTicketResponse>>(await staff.GetAsync(path, Ct));

    [Fact]
    public async Task Urgent_tickets_stand_first_and_then_those_that_wait_longest()
    {
        var owner = factory.CreateClientFor();
        var first = await OpenAsync(owner);
        var second = await OpenAsync(owner);
        var urgent = await OpenAsync(owner, urgent: true);
        var staff = factory.CreateClientFor(roles: "support");

        var mine = (await ListAsync(staff)).Select(t => t.Ticket.Id).Where(id => id == first.Id || id == second.Id || id == urgent.Id);
        mine.ShouldBe([urgent.Id, first.Id, second.Id]);

        (await ReadAsync<TicketResponse>(await StaffAsync(staff, urgent.Id, "urgent", new UrgentRequest(false)))).Urgent.ShouldBeFalse();
    }

    [Fact]
    public async Task Who_takes_a_ticket_answers_it_and_can_give_it_to_a_colleague()
    {
        var ticket = await OpenAsync(factory.CreateClientFor());
        var (anna, borys) = (Guid.NewGuid(), Guid.NewGuid());
        var (a, b) = (factory.CreateClientFor(anna, "support"), factory.CreateClientFor(borys, "support"));
        await ListAsync(a);

        (await ReadAsync<TicketResponse>(await StaffAsync(a, ticket.Id, "take"))).Staff!.Mine.ShouldBeTrue();
        await ShouldRefuseAsync(await StaffAsync(b, ticket.Id, "take"), HttpStatusCode.Conflict, "TicketTaken");
        await ShouldRefuseAsync(await b.PostAsJsonAsync($"/tickets/{ticket.Id}/messages", new ReplyRequest("Hi"), Ct), HttpStatusCode.Conflict, "TicketTaken");

        // Borys has never opened the queue, so nobody knows that they belong to the team.
        await ShouldRefuseAsync(await StaffAsync(a, ticket.Id, "hand-over", new HandOverRequest(borys)), HttpStatusCode.BadRequest, "UnknownColleague");
        await ListAsync(b);
        (await ReadAsync<List<ColleagueResponse>>(await a.GetAsync("/staff/colleagues", Ct))).ShouldContain(c => c.Id == borys);
        await ReadAsync<TicketResponse>(await StaffAsync(a, ticket.Id, "hand-over", new HandOverRequest(borys)));

        (await ListAsync(b)).ShouldContain(t => t.Ticket.Id == ticket.Id && t.Mine && t.AssigneeName == "Test User");
        await ReadAsync<TicketResponse>(await StaffAsync(b, ticket.Id, "hand-over", new HandOverRequest(null)));
        (await ListAsync(a)).ShouldContain(t => t.Ticket.Id == ticket.Id && t.AssigneeId == null);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Who_has_left_the_team_keeps_no_ticket_and_is_offered_to_nobody(bool blocked)
    {
        var ticket = await OpenAsync(factory.CreateClientFor());
        var (anna, borys) = (Guid.NewGuid(), Guid.NewGuid());
        var (a, b) = (factory.CreateClientFor(anna, "support"), factory.CreateClientFor(borys, "support"));
        await ListAsync(a);
        await ListAsync(b);
        await ReadAsync<TicketResponse>(await StaffAsync(a, ticket.Id, "take"));

        await factory.DeliverAsync(blocked ? new UserBlocked { UserId = anna.ToString() } : (Google.Protobuf.IMessage)new UserRolesChanged { UserId = anna.ToString(), Roles = { "user" } }, anna);

        // The token still says "support" for some minutes, and the page that is open there asks for the queue again.
        await ListAsync(a);
        (await ReadAsync<List<ColleagueResponse>>(await b.GetAsync("/staff/colleagues", Ct))).ShouldNotContain(c => c.Id == anna);
        (await ReadAsync<TicketResponse>(await StaffAsync(b, ticket.Id, "take"))).Staff!.Mine.ShouldBeTrue();
        await ShouldRefuseAsync(await StaffAsync(b, ticket.Id, "hand-over", new HandOverRequest(anna)), HttpStatusCode.BadRequest, "UnknownColleague");

        await factory.DeliverAsync(new UserRolesChanged { UserId = anna.ToString(), Roles = { "support" } }, anna);
        (await ReadAsync<List<ColleagueResponse>>(await b.GetAsync("/staff/colleagues", Ct))).ShouldContain(c => c.Id == anna);
    }

    [Fact]
    public async Task A_ticket_left_for_more_than_a_day_looks_free_to_the_others()
    {
        var ticket = await OpenAsync(factory.CreateClientFor());
        var (a, b) = (factory.CreateClientFor(roles: "support"), factory.CreateClientFor(roles: "support"));
        await ReadAsync<TicketResponse>(await StaffAsync(a, ticket.Id, "take"));
        (await ListAsync(b)).Single(t => t.Ticket.Id == ticket.Id).AssigneeId.ShouldNotBeNull();

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var longAgo = DateTimeOffset.UtcNow - Ticket.HoldsFor - TimeSpan.FromHours(1);
            await scope.ServiceProvider.GetRequiredService<SupportDb>().Tickets.Where(t => t.Id == ticket.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.AssignedAt, longAgo).SetProperty(t => t.UpdatedAt, longAgo), Ct);
        }

        var row = (await ListAsync(b)).Single(t => t.Ticket.Id == ticket.Id);
        (row.AssigneeId, row.AssigneeName).ShouldBe((null, null));
        (await ReadAsync<TicketResponse>(await b.GetAsync($"/tickets/{ticket.Id}", Ct))).Staff!.AssigneeId.ShouldBeNull();
        (await ListAsync(a)).Single(t => t.Ticket.Id == ticket.Id).Mine.ShouldBeTrue();

        (await ReadAsync<TicketResponse>(await StaffAsync(b, ticket.Id, "take"))).Staff!.Mine.ShouldBeTrue();
        (await ListAsync(a)).Single(t => t.Ticket.Id == ticket.Id).Mine.ShouldBeFalse();
    }

    [Fact]
    public async Task An_admin_sees_only_the_tickets_support_asked_about_and_the_owner_sees_no_notes()
    {
        var owner = factory.CreateClientFor();
        var ticket = await OpenAsync(owner);
        var support = factory.CreateClientFor(roles: "support");
        var admin = factory.CreateClientFor(roles: "admin");
        (await admin.GetAsync($"/tickets/{ticket.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        (await ReadAsync<TicketResponse>(await StaffAsync(support, ticket.Id, "ask-admin", new ReplyRequest("Is it a known fault?")))).Staff!.AdminQuestion.ShouldBe("waiting");

        var row = (await ListAsync(admin, "/staff/tickets/for-admin")).Single(t => t.Ticket.Id == ticket.Id);
        (row.AdminQuestion, row.Ticket.MessageCount, row.LastText).ShouldBe(("waiting", 1, "It stopped speaking."));
        var answered = await ReadAsync<TicketResponse>(await StaffAsync(admin, ticket.Id, "notes", new ReplyRequest("Yes, fixed tomorrow.")));
        answered.Staff!.AdminQuestion.ShouldBe("answered");
        answered.Messages.Count(m => m.Internal).ShouldBe(2);
        (await ReadAsync<TicketResponse>(await support.GetAsync($"/tickets/{ticket.Id}", Ct))).Staff!.Mine.ShouldBeTrue();

        var seen = await ReadAsync<TicketResponse>(await owner.GetAsync($"/tickets/{ticket.Id}", Ct));
        seen.Messages.Select(m => m.Text).ShouldBe(["It stopped speaking."]);
        seen.Staff.ShouldBeNull();
        (await ReadAsync<List<TicketSummaryResponse>>(await owner.GetAsync("/tickets", Ct))).Single().LastFromStaff.ShouldBeFalse();
    }

    [Fact]
    public async Task A_note_of_the_admin_who_has_asked_is_no_answer()
    {
        var ticket = await OpenAsync(factory.CreateClientFor());
        var both = factory.CreateClientFor(null, "support", "admin");
        await StaffAsync(both, ticket.Id, "ask-admin", new ReplyRequest("Is it a known fault?"));

        (await ReadAsync<TicketResponse>(await StaffAsync(both, ticket.Id, "notes", new ReplyRequest("It happens only at night.")))).Staff!.AdminQuestion.ShouldBe("waiting");

        var other = factory.CreateClientFor(roles: "admin");
        (await ReadAsync<TicketResponse>(await StaffAsync(other, ticket.Id, "notes", new ReplyRequest("Yes, it is.")))).Staff!.AdminQuestion.ShouldBe("answered");
    }

    [Fact]
    public async Task What_waits_for_an_admin_stands_first_and_then_the_newest_questions()
    {
        var (support, admin) = (factory.CreateClientFor(roles: "support"), factory.CreateClientFor(roles: "admin"));
        var tickets = new List<Guid>();
        for (var i = 0; i < 4; i++)
        {
            var ticket = await OpenAsync(factory.CreateClientFor());
            await StaffAsync(support, ticket.Id, "ask-admin", new ReplyRequest("Why?"));
            tickets.Add(ticket.Id);
        }

        await StaffAsync(admin, tickets[0], "notes", new ReplyRequest("So."));
        await StaffAsync(admin, tickets[1], "notes", new ReplyRequest("So."));

        (await ListAsync(admin, "/staff/tickets/for-admin")).Select(t => t.Ticket.Id).Where(tickets.Contains).ShouldBe([tickets[2], tickets[3], tickets[1], tickets[0]]);
    }

    [Fact]
    public async Task The_beginning_of_a_long_message_does_not_end_with_half_an_emoji()
    {
        var text = new string('a', 159) + "👩‍👩‍👧" + new string('b', 20);
        var ticket = await ReadAsync<TicketResponse>(await factory.CreateClientFor().PostAsJsonAsync("/tickets", new OpenTicketRequest("Family", text), Ct));

        var row = (await ListAsync(factory.CreateClientFor(roles: "support"))).Single(t => t.Ticket.Id == ticket.Id);

        row.LastText.ShouldBe(new string('a', 159) + "…");
    }

    [Fact]
    public async Task An_admin_may_answer_the_person_and_support_keeps_the_ticket()
    {
        var ticket = await OpenAsync(factory.CreateClientFor());
        var support = factory.CreateClientFor(roles: "support");
        await StaffAsync(support, ticket.Id, "ask-admin", new ReplyRequest("Can you answer?"));

        var answered = await ReadAsync<TicketResponse>(await factory.CreateClientFor(roles: "admin").PostAsJsonAsync($"/tickets/{ticket.Id}/messages", new ReplyRequest("It is fixed."), Ct));

        (answered.Status, answered.Staff!.AdminQuestion).ShouldBe(("answered", "answered"));
        (await ReadAsync<TicketResponse>(await support.GetAsync($"/tickets/{ticket.Id}", Ct))).Staff!.Mine.ShouldBeTrue();
    }

    [Fact]
    public async Task The_history_is_own_answers_or_everybodys_and_can_be_searched()
    {
        var subject = $"Гучність 100% {Guid.NewGuid():N}";
        var owner = factory.CreateClientFor();
        var ticket = await OpenAsync(owner, subject);
        await OpenAsync(owner, "Earlier");
        var (support, other) = (factory.CreateClientFor(roles: "support"), factory.CreateClientFor(roles: "support"));
        var answered = await ReadAsync<TicketResponse>(await support.PostAsJsonAsync($"/tickets/{ticket.Id}/messages", new ReplyRequest("Press louder."), Ct));
        answered.Staff!.Earlier.Select(t => t.Subject).ShouldBe(["Earlier"]);

        async Task<int> Found(HttpClient who, string query) =>
            (await ReadAsync<StaffTicketPage>(await who.GetAsync($"/staff/tickets/history?{query}", Ct))).Items.Count(t => t.Ticket.Id == ticket.Id);
        (await Found(support, string.Empty)).ShouldBe(1);
        (await Found(other, string.Empty)).ShouldBe(0);
        (await Found(other, $"everybody=true&search={Uri.EscapeDataString("гучність 100%")}")).ShouldBe(1);
        (await Found(other, "everybody=true&search=100_")).ShouldBe(0);
    }

    [Fact]
    public async Task The_owner_says_whether_it_helped()
    {
        var owner = factory.CreateClientFor();
        var ticket = await OpenAsync(owner);
        var support = factory.CreateClientFor(roles: "support");
        await ShouldRefuseAsync(await owner.PostAsJsonAsync($"/tickets/{ticket.Id}/helped", new RateRequest(true), Ct), HttpStatusCode.Conflict, "TicketNotClosed");
        await support.PostAsync($"/tickets/{ticket.Id}/close", null, Ct);

        (await support.PostAsJsonAsync($"/tickets/{ticket.Id}/helped", new RateRequest(true), Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await ReadAsync<TicketResponse>(await owner.PostAsJsonAsync($"/tickets/{ticket.Id}/helped", new RateRequest(true), Ct))).Helped.ShouldBe(true);
    }

    [Fact]
    public async Task A_spoken_message_can_be_listened_to_by_support_and_by_no_stranger()
    {
        var owner = factory.CreateClientFor();
        var ticket = await OpenAsync(owner);
        var path = $"/tickets/{ticket.Id}/messages/{ticket.Messages[0].Id}/recording";
        byte[] sound = [0x1A, 0x45, 0xDF, 0xA3];

        async Task<HttpResponseMessage> PutAsync(HttpClient who, byte[] data)
        {
            using var body = new ByteArrayContent(data) { Headers = { ContentType = MediaTypeHeaderValue.Parse("audio/webm;codecs=opus") } };
            return await who.PutAsync(path, body, Ct);
        }

        var support = factory.CreateClientFor(roles: "support");
        (await PutAsync(support, sound)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        await ShouldRefuseAsync(await PutAsync(owner, new byte[TicketRecording.MaxBytes + 10]), HttpStatusCode.BadRequest, "InvalidRecording");
        (await PutAsync(owner, sound)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await ReadAsync<TicketResponse>(await support.GetAsync($"/tickets/{ticket.Id}", Ct))).Messages[0].Spoken.ShouldBeTrue();
        var heard = await support.GetAsync(path, Ct);
        heard.Content.Headers.ContentType!.MediaType.ShouldBe("audio/webm");
        (await heard.Content.ReadAsByteArrayAsync(Ct)).ShouldBe(sound);
        (await factory.CreateClientFor().GetAsync(path, Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Frequent_questions_come_with_the_release_and_the_team_changes_them()
    {
        var (user, support) = (factory.CreateClientFor(), factory.CreateClientFor(roles: "support"));
        async Task<List<QuestionResponse>> All(string language) => await ReadAsync<List<QuestionResponse>>(await user.GetAsync($"/questions?language={language}", Ct));
        (await All("uk"))[0].Question.ShouldBe("Чому пристрій мовчить?");
        (await All("en"))[0].Question.ShouldBe("Why is the device silent?");

        var added = await ReadAsync<QuestionResponse>(await support.PostAsJsonAsync("/staff/questions", new QuestionRequest("uk", " Як увімкнути? ", "Кнопкою."), Ct));
        await support.PutAsJsonAsync($"/staff/questions/{added.Id}", new QuestionRequest("uk", "Як увімкнути пристрій?", "Кнопкою збоку."), Ct);
        (await All("uk"))[^1].ShouldBe(new QuestionResponse(added.Id, "uk", "Як увімкнути пристрій?", "Кнопкою збоку."));
        await ShouldRefuseAsync(await support.PostAsJsonAsync("/staff/questions", new QuestionRequest("uk", " ", "x"), Ct), HttpStatusCode.BadRequest, "InvalidQuestion");
        await ShouldRefuseAsync(await support.PostAsJsonAsync("/staff/questions", new QuestionRequest("de", "Wie?", "x"), Ct), HttpStatusCode.BadRequest, "InvalidLanguage");

        (await support.DeleteAsync($"/staff/questions/{added.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await All("uk")).ShouldNotContain(q => q.Id == added.Id);
    }

    [Fact]
    public async Task The_team_keeps_ready_replies()
    {
        var support = factory.CreateClientFor(roles: "support");
        var added = await ReadAsync<QuickReplyResponse>(await support.PostAsJsonAsync("/staff/quick-replies", new QuickReplyRequest("Restart", "Hold the button for 10 seconds."), Ct));
        await support.PutAsJsonAsync($"/staff/quick-replies/{added.Id}", new QuickReplyRequest("Restart it", "Hold it."), Ct);
        async Task<List<QuickReplyResponse>> All() => await ReadAsync<List<QuickReplyResponse>>(await support.GetAsync("/staff/quick-replies", Ct));
        (await All()).ShouldContain(new QuickReplyResponse(added.Id, "Restart it", "Hold it."));

        await support.DeleteAsync($"/staff/quick-replies/{added.Id}", Ct);
        (await All()).ShouldNotContain(q => q.Id == added.Id);
    }
}
