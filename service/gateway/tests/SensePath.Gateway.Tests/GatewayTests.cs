using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;

namespace SensePath.Gateway.Tests;

public class GatewayTests(GatewayFactory factory) : IClassFixture<GatewayFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Public_auth_routes_are_proxied_without_token_and_prefix_is_removed()
    {
        var response = await factory.CreateClient().PostAsJsonAsync("/api/identity/auth/login", new { email = "a@b.c" }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        factory.Identity.Requests.ShouldContain(r => r.Path == "/auth/login");
    }

    [Fact]
    public async Task Protected_route_without_token_is_rejected_at_the_gateway()
    {
        var before = factory.Identity.Requests.Count(r => r.Path == "/users/me");

        var response = await factory.CreateClient().GetAsync("/api/identity/users/me", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        factory.Identity.Requests.Count(r => r.Path == "/users/me").ShouldBe(before);
    }

    [Fact]
    public async Task Valid_token_is_accepted_and_forwarded_downstream()
    {
        var token = factory.Identity.IssueToken("user");
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var response = await client.GetAsync("/api/identity/users/me", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        factory.Identity.Requests.ShouldContain(r => r.Path == "/users/me" && r.Authorization == $"Bearer {token}");
    }

    [Fact]
    public async Task Token_signed_by_unknown_key_is_rejected()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", FakeIdentityService.IssueTokenWithForeignKey());

        var response = await client.GetAsync("/api/identity/users/me", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Jwks_is_public()
    {
        var response = await factory.CreateClient().GetAsync("/api/identity/.well-known/jwks.json", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Unknown_routes_return_not_found()
    {
        var response = await factory.CreateClient().GetAsync("/api/nope", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Cors_preflight_allows_configured_origin_only()
    {
        var client = factory.CreateClient();

        var allowed = await client.SendAsync(Preflight("https://app.sensepath.test"), Ct);
        var denied = await client.SendAsync(Preflight("https://evil.example"), Ct);

        allowed.Headers.GetValues("Access-Control-Allow-Origin").ShouldBe(["https://app.sensepath.test"]);
        denied.Headers.Contains("Access-Control-Allow-Origin").ShouldBeFalse();
    }

    [Fact]
    public async Task Health_endpoints_are_available()
    {
        var client = factory.CreateClient();

        (await client.GetAsync("/health/live", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await client.GetAsync("/health/ready", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    private static HttpRequestMessage Preflight(string origin)
    {
        var request = new HttpRequestMessage(HttpMethod.Options, "/api/identity/auth/login");
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "content-type,authorization");
        return request;
    }
}

public sealed class KeyRotationTests : IAsyncLifetime
{
    private readonly GatewayFactory _factory = new();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public ValueTask InitializeAsync() => _factory.InitializeAsync();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Gateway_picks_up_rotated_signing_key()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new("Bearer", _factory.Identity.IssueToken("user"));
        (await client.GetAsync("/api/identity/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

        _factory.Identity.RotateKey();
        client.DefaultRequestHeaders.Authorization = new("Bearer", _factory.Identity.IssueToken("user"));

        (await client.GetAsync("/api/identity/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Tokens_with_unknown_keys_do_not_flood_identity_with_key_downloads()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new("Bearer", FakeIdentityService.IssueTokenWithForeignKey());

        for (var i = 0; i < 5; i++)
        {
            (await client.GetAsync("/api/identity/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        }

        // One download for the cache, one forced download; the cache's own background refresh may add one.
        _factory.Identity.JwksRequests.ShouldBeLessThanOrEqualTo(3);
    }
}

public sealed class RateLimitTests : IAsyncLifetime
{
    private readonly GatewayFactory _factory = new() { AuthPermitLimit = 3 };

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public ValueTask InitializeAsync() => _factory.InitializeAsync();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Auth_endpoints_are_rate_limited()
    {
        var client = _factory.CreateClient();
        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 4; i++)
        {
            statuses.Add((await client.PostAsJsonAsync("/api/identity/auth/login", new { }, Ct)).StatusCode);
        }

        statuses.ShouldBe([HttpStatusCode.OK, HttpStatusCode.OK, HttpStatusCode.OK, HttpStatusCode.TooManyRequests]);
    }
}
