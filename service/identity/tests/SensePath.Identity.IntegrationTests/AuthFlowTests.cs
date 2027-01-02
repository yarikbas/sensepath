using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Identity.Api.Endpoints;
using SensePath.Identity.Infrastructure.Persistence;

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
    public async Task Registering_a_taken_address_gets_the_same_answer_and_changes_nothing()
    {
        var client = factory.CreateClient();
        var owner = await factory.RegisterAsync(client, "dup@example.com");

        var response = await factory.RegisterOnlyAsync(client, "dup@example.com", "Stranger");

        response.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        (await IdentityApiFactory.CodeIdAsync(response)).ShouldNotBe(Guid.Empty);
        factory.Mailbox.LettersTo("dup@example.com").Count.ShouldBe(2);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", owner.AccessToken);
        (await client.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.DisplayName.ShouldBe("Test User");
    }

    [Fact]
    public async Task An_address_with_an_apostrophe_can_register()
    {
        var response = await factory.RegisterOnlyAsync(factory.CreateClient(), "o'neil@example.com");

        response.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        factory.Mailbox.LettersTo("o'neil@example.com").ShouldHaveSingleItem();
    }

    [Theory]
    [InlineData("/auth/register", "{}")]
    [InlineData("/auth/register", """{"email":"zero@example.com","displayName":"Zero\u0000"}""")]
    [InlineData("/auth/login", "{}")]
    [InlineData("/auth/login", """{"email":"zero\u0000@example.com","password":"x"}""")]
    [InlineData("/auth/refresh", "{}")]
    [InlineData("/auth/logout", """{"refreshToken":null}""")]
    [InlineData("/auth/code", "null")]
    [InlineData("/auth/code", "{}")]
    [InlineData("/auth/code/confirm", "{}")]
    public async Task A_broken_request_is_refused_without_a_server_error(string path, string body)
    {
        using var content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");

        (await factory.CreateClient().PostAsync(path, content, Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("POST", "/auth/register", "{bad json")]
    [InlineData("POST", "/auth/login", "{bad json")]
    [InlineData("POST", "/auth/login", "")]
    public async Task A_body_that_cannot_be_read_gets_a_400_with_an_explanation(string method, string path, string body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Parse(method), path) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };

        var response = await factory.CreateClient().SendAsync(request, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType.ShouldNotBeNull().MediaType.ShouldBe("application/problem+json");
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidRequest");
    }

    [Fact]
    public async Task Invalid_registration_input_returns_validation_problem()
    {
        var response = await factory.CreateClient()
            .PostAsJsonAsync("/auth/register", new RegisterRequest("not-an-email", "", "Password123", "xx"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await response.Content.ReadAsStringAsync(Ct);
        body.ShouldContain("InvalidEmail");
        body.ShouldContain("InvalidDisplayName");
        body.ShouldContain("UnsupportedLanguage");
    }

    [Theory]
    [InlineData("olena@gmail")]
    [InlineData("olena@gmail.c")]
    [InlineData("Olena <olena@example.com>")]
    public async Task An_address_nobody_can_write_to_is_refused(string email)
    {
        var response = await factory.CreateClient().PostAsJsonAsync("/auth/register", new RegisterRequest(email, "Olena", "Password123"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidEmail");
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

        var next = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(second.RefreshToken), Ct);
        var third = (await next.Content.ReadFromJsonAsync<TokenResponse>(Ct))!;

        var reuse = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(first.RefreshToken), Ct);
        reuse.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        var afterReuse = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(third.RefreshToken), Ct);
        afterReuse.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task A_lost_answer_does_not_sign_the_person_out()
    {
        var client = factory.CreateClient();
        var first = await factory.RegisterAsync(client);
        await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(first.RefreshToken), Ct);

        var again = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(first.RefreshToken), Ct);

        again.StatusCode.ShouldBe(HttpStatusCode.OK);
        var tokens = (await again.Content.ReadFromJsonAsync<TokenResponse>(Ct))!;
        (await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken), Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Simultaneous_refreshes_leave_one_session()
    {
        var client = factory.CreateClient();
        var tokens = await factory.RegisterAsync(client);

        var answers = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ =>
            client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken), Ct)));

        answers.ShouldContain(a => a.StatusCode == HttpStatusCode.OK);
        answers.Where(a => a.StatusCode != HttpStatusCode.OK)
            .ShouldAllBe(a => a.StatusCode == HttpStatusCode.Conflict);
        var person = Guid.Parse(new Microsoft.IdentityModel.JsonWebTokens.JsonWebToken(tokens.AccessToken).Subject);
        await using var scope = factory.Services.CreateAsyncScope();
        (await scope.ServiceProvider.GetRequiredService<IdentityDb>().RefreshTokens.CountAsync(t => t.UserId == person && t.RevokedAt == null, Ct)).ShouldBe(1);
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
