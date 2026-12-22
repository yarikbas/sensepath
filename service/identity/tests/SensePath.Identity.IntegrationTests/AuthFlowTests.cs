using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using SensePath.Identity.Api.Endpoints;

namespace SensePath.Identity.IntegrationTests;

public class AuthFlowTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Registered_user_can_read_own_profile_with_user_role()
    {
        var client = factory.CreateClient();
        var tokens = await factory.RegisterAsync(client, "profile@example.com");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens.AccessToken);

        var me = await client.GetFromJsonAsync<UserResponse>("/users/me", Ct);

        me!.Email.ShouldBe("profile@example.com");
        me.PreferredLanguage.ShouldBe("uk");
        me.Roles.ShouldBe(["user"]);
    }

    [Fact]
    public async Task Duplicate_email_is_rejected()
    {
        var client = factory.CreateClient();
        await factory.RegisterAsync(client, "dup@example.com");

        var response = await client.PostAsJsonAsync("/auth/register", new RegisterRequest("dup@example.com", "Password123", "Dup", "uk"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Invalid_registration_input_returns_validation_problem()
    {
        var response = await factory.CreateClient()
            .PostAsJsonAsync("/auth/register", new RegisterRequest("not-an-email", "Password123", "", "xx"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await response.Content.ReadAsStringAsync(Ct);
        body.ShouldContain("InvalidEmail");
        body.ShouldContain("InvalidDisplayName");
        body.ShouldContain("UnsupportedLanguage");
    }

    [Fact]
    public async Task Login_with_wrong_password_is_unauthorized()
    {
        var client = factory.CreateClient();
        await factory.RegisterAsync(client, "wrong-pass@example.com");

        var response = await client.PostAsJsonAsync("/auth/login", new LoginRequest("wrong-pass@example.com", "nope-nope"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Refresh_rotates_and_reuse_revokes_session()
    {
        var client = factory.CreateClient();
        var first = await factory.RegisterAsync(client);

        var rotated = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(first.RefreshToken), Ct);
        rotated.StatusCode.ShouldBe(HttpStatusCode.OK);
        var second = (await rotated.Content.ReadFromJsonAsync<TokenResponse>(Ct))!;

        var reuse = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(first.RefreshToken), Ct);
        reuse.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        var afterReuse = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(second.RefreshToken), Ct);
        afterReuse.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Only_one_of_simultaneous_refreshes_gets_a_new_session()
    {
        var client = factory.CreateClient();
        var tokens = await factory.RegisterAsync(client);

        var answers = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ =>
            client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken), Ct)));

        answers.Count(a => a.StatusCode == HttpStatusCode.OK).ShouldBe(1);
        answers.Where(a => a.StatusCode != HttpStatusCode.OK)
            .ShouldAllBe(a => a.StatusCode == HttpStatusCode.Conflict || a.StatusCode == HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Logout_invalidates_refresh_token()
    {
        var client = factory.CreateClient();
        var tokens = await factory.RegisterAsync(client);

        (await client.PostAsJsonAsync("/auth/logout", new RefreshRequest(tokens.RefreshToken), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Profile_requires_authentication()
    {
        var response = await factory.CreateClient().GetAsync("/users/me", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Jwks_publishes_rsa_signing_key()
    {
        var jwks = await factory.CreateClient().GetFromJsonAsync<JwksDocument>("/.well-known/jwks.json", Ct);

        var key = jwks!.Keys.ShouldHaveSingleItem();
        key.Kty.ShouldBe("RSA");
        key.Alg.ShouldBe("RS256");
        key.Kid.ShouldNotBeNullOrWhiteSpace();
    }

    [Fact]
    public async Task Health_endpoints_report_healthy()
    {
        var client = factory.CreateClient();

        (await client.GetAsync("/health/live", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await client.GetAsync("/health/ready", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    private sealed record JwksDocument(IReadOnlyList<JwkDocument> Keys);

    private sealed record JwkDocument(string Kty, string Alg, string Kid);
}
