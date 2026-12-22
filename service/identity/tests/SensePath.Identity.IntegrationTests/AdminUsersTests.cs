using System.Net;
using System.Net.Http.Json;
using SensePath.Identity.Api.Endpoints;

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

        (await LoginAsync(email, "Password123")).ShouldBe(HttpStatusCode.OK);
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
