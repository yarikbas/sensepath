using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using SensePath.Identity.Api.Endpoints;

namespace SensePath.Identity.IntegrationTests;

/// <summary>What a person does on the site is their own choice; staff roles are not.</summary>
public class OwnRolesTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<IEnumerable<string>> RolesAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.Roles.Order();

    [Fact]
    public async Task A_person_changes_what_they_do_and_the_next_token_says_so()
    {
        var client = factory.CreateClient();
        var tokens = await factory.RegisterAsync(client);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens.AccessToken);

        (await client.PutAsJsonAsync("/users/me/roles", new SetRolesRequest(["helper"]), Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await RolesAsync(client)).ShouldBe(["helper"]);
        var refreshed = await (await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken), Ct)).Content.ReadFromJsonAsync<TokenResponse>(Ct);
        new Microsoft.IdentityModel.JsonWebTokens.JsonWebToken(refreshed!.AccessToken).Claims
            .Where(c => c.Type == "role").Select(c => c.Value).ShouldBe(["helper"]);
    }

    [Theory]
    [InlineData("admin")]
    [InlineData("support")]
    [InlineData("annotator")]
    public async Task Nobody_gives_themselves_a_staff_role(string role)
    {
        var client = await factory.CreateClientWithRoleAsync("helper");

        (await client.PutAsJsonAsync("/users/me/roles", new SetRolesRequest(["user", role]), Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await factory.CreateClient().PostAsJsonAsync("/auth/register", new RegisterRequest($"{role}-me@example.com", "Eve", "uk", [role]), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        (await RolesAsync(client)).ShouldBe(["helper", "user"]);
    }

    [Fact]
    public async Task A_staff_role_stays_when_its_owner_chooses_nothing_else()
    {
        var support = await factory.CreateClientWithRoleAsync("support");

        (await support.PutAsJsonAsync("/users/me/roles", new SetRolesRequest([]), Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await RolesAsync(support)).ShouldBe(["support"]);
    }

    [Fact]
    public async Task Somebody_without_a_staff_role_keeps_at_least_one()
    {
        var client = await factory.CreateClientWithRoleAsync("helper");

        var response = await client.PutAsJsonAsync("/users/me/roles", new SetRolesRequest([]), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("NoRole");
    }

    [Fact]
    public async Task Registration_takes_the_choice()
    {
        var client = factory.CreateClient();
        var email = $"both-{Guid.NewGuid():N}@example.com";
        (await client.PostAsJsonAsync("/auth/register", new RegisterRequest(email, "Olena", "uk", ["user", "helper"]), Ct)).EnsureSuccessStatusCode();
        var (userId, token) = factory.Mailbox.LastLink(email);
        var tokens = await (await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(userId, token, "Password123"), Ct)).Content.ReadFromJsonAsync<TokenResponse>(Ct);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens!.AccessToken);

        (await RolesAsync(client)).ShouldBe(["helper", "user"]);
    }
}
