using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Identity.Api.Endpoints;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Identity.IntegrationTests;

public class AdminUsersTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Regular_user_cannot_list_users()
    {
        var client = await factory.CreateClientWithRoleAsync("helper");

        var response = await client.GetAsync("/admin/users", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Support_can_list_and_search_users_but_not_change_roles()
    {
        var target = await RegisterTargetAsync("search-me");
        var support = await factory.CreateClientWithRoleAsync("support");

        var page = await support.GetFromJsonAsync<UserPageResponse>("/admin/users?search=search-me", Ct);
        page!.Items.ShouldContain(u => u.Id == target);

        var change = await support.PutAsJsonAsync($"/admin/users/{target}/roles", new SetRolesRequest(["annotator"]), Ct);
        change.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Admin_can_replace_roles()
    {
        var target = await RegisterTargetAsync("promote-me");
        var admin = await factory.CreateClientWithRoleAsync("admin");

        var change = await admin.PutAsJsonAsync($"/admin/users/{target}/roles", new SetRolesRequest(["user", "annotator"]), Ct);
        change.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var page = await admin.GetFromJsonAsync<UserPageResponse>("/admin/users?search=promote-me", Ct);
        page!.Items.Single(u => u.Id == target).Roles.OrderBy(r => r).ShouldBe(["annotator", "user"]);
    }

    [Fact]
    public async Task A_person_asks_to_become_an_annotator_and_an_admin_says_yes_or_no()
    {
        var person = await factory.CreateClientWithRoleAsync("helper");
        var admin = await factory.CreateClientWithRoleAsync("admin");
        var me = (await person.GetFromJsonAsync<UserResponse>("/users/me", Ct))!;
        me.AnnotatorRequest.ShouldBeNull();
        me.RegisteredAt.ShouldBeGreaterThan(DateTimeOffset.UtcNow.AddMinutes(-5));

        (await person.PutAsync("/users/me/annotator-request", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await admin.GetFromJsonAsync<UserPageResponse>("/admin/users?annotatorRequests=true&pageSize=100", Ct))!.Items.ShouldContain(u => u.Id == me.Id && u.AnnotatorRequest == "Waiting");
        (await person.DeleteAsync($"/admin/users/{me.Id}/annotator-request", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await admin.DeleteAsync($"/admin/users/{me.Id}/annotator-request", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await admin.DeleteAsync($"/admin/users/{me.Id}/annotator-request", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound, "there is nothing to answer any more");
        (await person.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.AnnotatorRequest.ShouldBe("Declined");

        (await person.PutAsync("/users/me/annotator-request", null, Ct)).EnsureSuccessStatusCode();
        (await admin.PutAsJsonAsync($"/admin/users/{me.Id}/roles", new SetRolesRequest(["helper", "annotator"]), Ct)).EnsureSuccessStatusCode();
        var now = (await person.GetFromJsonAsync<UserResponse>("/users/me", Ct))!;
        now.Roles.ShouldContain("annotator");
        now.AnnotatorRequest.ShouldBeNull();
        (await person.PutAsync("/users/me/annotator-request", null, Ct)).EnsureSuccessStatusCode();
        (await person.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.AnnotatorRequest.ShouldBeNull("they are an annotator already");
        (await admin.GetFromJsonAsync<UserPageResponse>("/admin/users?role=annotator&pageSize=100", Ct))!.Items.ShouldAllBe(u => u.Roles.Contains("annotator"));
    }

    [Fact]
    public async Task A_request_can_be_taken_back()
    {
        var person = await factory.CreateClientWithRoleAsync("user");
        (await person.PutAsync("/users/me/annotator-request", null, Ct)).EnsureSuccessStatusCode();

        (await person.DeleteAsync("/users/me/annotator-request", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await person.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.AnnotatorRequest.ShouldBeNull();
    }

    [Fact]
    public async Task The_journal_remembers_what_admins_did()
    {
        var target = await RegisterTargetAsync("in-journal");
        var admin = await factory.CreateClientWithRoleAsync("admin");
        var me = (await admin.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.Id;

        await admin.PutAsJsonAsync($"/admin/users/{target}/roles", new SetRolesRequest(["annotator", "helper"]), Ct);
        await admin.PutAsJsonAsync($"/admin/users/{target}/roles", new SetRolesRequest(["annotator", "helper"]), Ct);
        await admin.PutAsync($"/admin/users/{target}/block", null, Ct);
        await admin.DeleteAsync($"/admin/users/{target}/block", Ct);

        var actions = (await admin.GetFromJsonAsync<SensePath.ServiceDefaults.AdminActionResponse[]>("/admin/journal", Ct))!.Where(a => a.AdminId == me).ToList();
        actions.Select(a => a.Kind).ShouldBe(["unblocked", "blocked", "rolesChanged"], "newest first, and what changes nothing is not there");
        actions.ShouldAllBe(a => a.Subject.StartsWith("in-journal"));
        actions[2].Details.ShouldBe("+annotator +helper -user");
        var older = await admin.GetFromJsonAsync<SensePath.ServiceDefaults.AdminActionResponse[]>($"/admin/journal?before={Uri.EscapeDataString(actions[1].At.ToString("O"))}", Ct);
        older!.Where(a => a.AdminId == me).Select(a => a.Kind).ShouldBe(["rolesChanged"], "older than the block");
        (await (await factory.CreateClientWithRoleAsync("support")).GetAsync("/admin/journal", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task An_admin_learns_what_people_of_the_journal_are_called()
    {
        var known = await RegisterTargetAsync("named");
        var gone = Guid.NewGuid();
        var url = $"/admin/users/names?ids={known}&ids={gone}";
        var admin = await factory.CreateClientWithRoleAsync("admin");

        var names = await admin.GetFromJsonAsync<Dictionary<Guid, string>>(url, Ct);

        names!.ShouldHaveSingleItem().Key.ShouldBe(known);
        names![known].ShouldNotBeNullOrWhiteSpace();
        (await (await factory.CreateClientWithRoleAsync("support")).GetAsync(url, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Search_takes_an_underscore_for_what_it_is()
    {
        await RegisterTargetAsync("under_score");
        await RegisterTargetAsync("underXscore");
        var admin = await factory.CreateClientWithRoleAsync("admin");

        var found = (await admin.GetFromJsonAsync<UserPageResponse>("/admin/users?search=under_score", Ct))!.Items;

        found.ShouldHaveSingleItem().Email.ShouldContain("under_score");
    }

    [Fact]
    public async Task Admin_cannot_give_up_the_own_admin_role_so_the_site_always_has_an_admin()
    {
        var admin = await factory.CreateClientWithRoleAsync("admin");
        var me = await admin.GetFromJsonAsync<UserResponse>("/users/me", Ct);

        var change = await admin.PutAsJsonAsync($"/admin/users/{me!.Id}/roles", new SetRolesRequest(["user"]), Ct);
        change.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await change.Content.ReadAsStringAsync(Ct)).ShouldContain("OwnAdminRole");

        (await admin.PutAsJsonAsync($"/admin/users/{me.Id}/roles", new SetRolesRequest(["admin", "annotator"]), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Unknown_role_is_rejected()
    {
        var target = await RegisterTargetAsync("bad-role");
        var admin = await factory.CreateClientWithRoleAsync("admin");

        var change = await admin.PutAsJsonAsync($"/admin/users/{target}/roles", new SetRolesRequest(["superuser"]), Ct);

        change.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task A_person_is_never_left_without_a_role()
    {
        var target = await RegisterTargetAsync("keep-a-role");
        var admin = await factory.CreateClientWithRoleAsync("admin");

        var change = await admin.PutAsJsonAsync($"/admin/users/{target}/roles", new SetRolesRequest([]), Ct);

        change.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await change.Content.ReadAsStringAsync(Ct)).ShouldContain("NoRole");
    }

    [Fact]
    public async Task Two_admins_cannot_take_the_role_from_each_other()
    {
        var (first, second) = (await factory.CreateClientWithRoleAsync("admin"), await factory.CreateClientWithRoleAsync("admin"));
        var firstId = (await first.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.Id;
        var secondId = (await second.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.Id;

        var answers = await Task.WhenAll(
            first.PutAsJsonAsync($"/admin/users/{secondId}/roles", new SetRolesRequest(["user"]), Ct),
            second.PutAsJsonAsync($"/admin/users/{firstId}/roles", new SetRolesRequest(["user"]), Ct));

        answers.Select(a => a.StatusCode).Order().ToList().ShouldBe([HttpStatusCode.NoContent, HttpStatusCode.Forbidden], "the second one is not an admin any more, whatever the token says");
    }

    [Fact]
    public async Task Who_has_just_lost_the_admin_role_or_was_blocked_cannot_block_anybody()
    {
        var target = await RegisterTargetAsync("stays");
        var admin = await factory.CreateClientWithRoleAsync("admin");
        foreach (var block in new[] { false, true })
        {
            var former = await factory.CreateClientWithRoleAsync("admin");
            var formerId = (await former.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.Id;
            (await (block
                ? admin.PutAsync($"/admin/users/{formerId}/block", null, Ct)
                : admin.PutAsJsonAsync($"/admin/users/{formerId}/roles", new SetRolesRequest(["user"]), Ct))).EnsureSuccessStatusCode();

            (await former.PutAsync($"/admin/users/{target}/block", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
            (await former.DeleteAsync($"/admin/users/{target}/block", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        }
    }

    [Fact]
    public async Task Other_services_learn_which_roles_a_person_has_now()
    {
        var target = await RegisterTargetAsync("announced");
        var admin = await factory.CreateClientWithRoleAsync("admin");

        (await admin.PutAsJsonAsync($"/admin/users/{target}/roles", new SetRolesRequest(["user", "support"]), Ct)).EnsureSuccessStatusCode();
        (await admin.PutAsJsonAsync($"/admin/users/{target}/roles", new SetRolesRequest(["support", "user"]), Ct)).EnsureSuccessStatusCode();

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityDb>();
        (await db.Set<OutboxMessage>().Where(m => m.Topic == "identity.user-events" && m.Key == target.ToString()).ToListAsync(Ct))
            .Select(m => EventEnvelope.Parser.ParseFrom(m.Payload).Payload)
            .Where(p => p.TryUnpack<UserRolesChanged>(out _))
            .Select(p => p.Unpack<UserRolesChanged>())
            .ShouldHaveSingleItem("what changes nothing is not announced").Roles.Order().ShouldBe(["support", "user"]);
    }

    [Fact]
    public async Task Admin_blocks_a_person_who_is_then_out_until_unblocked()
    {
        var email = $"block-me-{Guid.NewGuid():N}@example.com";
        var client = factory.CreateClient();
        var tokens = await factory.RegisterAsync(client, email);
        client.DefaultRequestHeaders.Authorization = new("Bearer", tokens.AccessToken);
        var target = (await client.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.Id;
        var admin = await factory.CreateClientWithRoleAsync("admin");

        (await admin.PutAsync($"/admin/users/{target}/block", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken), Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await LoginAsync(email, "Password123")).ShouldBe(HttpStatusCode.Forbidden);
        (await LoginAsync(email, "Wrong-password-1")).ShouldBe(HttpStatusCode.Unauthorized);
        (await SearchAsync(admin, email)).Blocked.ShouldBeTrue();

        (await admin.DeleteAsync($"/admin/users/{target}/block", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await LoginAsync(email, "Password123")).ShouldBe(HttpStatusCode.Accepted);
        (await SearchAsync(admin, email)).Blocked.ShouldBeFalse();
    }

    [Fact]
    public async Task Only_an_admin_blocks_and_never_the_own_account()
    {
        var target = await RegisterTargetAsync("not-blocked");
        var support = await factory.CreateClientWithRoleAsync("support");
        (await support.PutAsync($"/admin/users/{target}/block", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await support.DeleteAsync($"/admin/users/{target}/block", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);

        var admin = await factory.CreateClientWithRoleAsync("admin");
        var me = await admin.GetFromJsonAsync<UserResponse>("/users/me", Ct);
        var own = await admin.PutAsync($"/admin/users/{me!.Id}/block", null, Ct);
        own.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await own.Content.ReadAsStringAsync(Ct)).ShouldContain("OwnAccount");

        (await admin.PutAsync($"/admin/users/{Guid.NewGuid()}/block", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    private async Task<HttpStatusCode> LoginAsync(string email, string password) =>
        (await factory.CreateClient().PostAsJsonAsync("/auth/login", new LoginRequest(email, password), Ct)).StatusCode;

    private static async Task<UserResponse> SearchAsync(HttpClient admin, string email) =>
        (await admin.GetFromJsonAsync<UserPageResponse>($"/admin/users?search={email}", Ct))!.Items.Single();

    private async Task<Guid> RegisterTargetAsync(string prefix)
    {
        var client = factory.CreateClient();
        var tokens = await factory.RegisterAsync(client, $"{prefix}-{Guid.NewGuid():N}@example.com");
        client.DefaultRequestHeaders.Authorization = new("Bearer", tokens.AccessToken);
        var me = await client.GetFromJsonAsync<UserResponse>("/users/me", Ct);
        return me!.Id;
    }

    private sealed record UserPageResponse(IReadOnlyList<UserResponse> Items, int Total, int Page, int PageSize);
}
