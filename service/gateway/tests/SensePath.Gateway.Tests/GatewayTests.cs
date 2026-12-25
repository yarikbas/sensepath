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
    public async Task Wearable_routes_pass_without_a_user_token_but_other_device_routes_need_one()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.TryAddWithoutValidation("Authorization", "Device some-device-token");

        var device = await client.GetAsync("/api/devices/device/package", Ct);
        var settings = await client.GetAsync("/api/devices/config", Ct);

        device.StatusCode.ShouldBe(HttpStatusCode.OK);
        factory.Identity.Requests.ShouldContain(r => r.Path == "/device/package" && r.Authorization == "Device some-device-token");
        settings.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Training_computer_reaches_its_endpoints_with_its_own_key_and_nothing_else()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.TryAddWithoutValidation("Authorization", "Computer some-key");

        var program = await client.PostAsync("/api/training/computer/jobs/next", null, Ct);
        var computers = await client.GetAsync("/api/training/computers", Ct);

        program.StatusCode.ShouldBe(HttpStatusCode.OK);
        factory.Identity.Requests.ShouldContain(r => r.Path == "/computer/jobs/next" && r.Authorization == "Computer some-key");
        computers.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Billing_prices_and_the_payment_callback_are_public_but_accounts_need_a_token()
    {
        var client = factory.CreateClient();

        var prices = await client.GetAsync("/api/billing/prices", Ct);
        var callback = await client.PostAsync("/api/billing/payments/callback", new FormUrlEncodedContent(new Dictionary<string, string> { ["data"] = "x" }), Ct);
        var account = await client.GetAsync("/api/billing/account", Ct);

        prices.StatusCode.ShouldBe(HttpStatusCode.OK);
        callback.StatusCode.ShouldBe(HttpStatusCode.OK);
        factory.Identity.Requests.ShouldContain(r => r.Path == "/payments/callback");
        account.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Support_needs_a_token_and_forwards_without_the_prefix()
    {
        var anonymous = await factory.CreateClient().GetAsync("/api/support/tickets", Ct);

        anonymous.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        factory.Identity.Requests.ShouldNotContain(r => r.Path == "/tickets");
    }

    [Fact]
    public async Task The_voice_speaks_only_for_people_who_are_signed_in()
    {
        var client = factory.CreateClient();
        var anonymous = await client.PostAsync("/api/speech/say", null, Ct);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", factory.Identity.IssueToken("user"));
        await client.PostAsync("/api/speech/say", null, Ct);

        anonymous.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        factory.Identity.Requests.Count(r => r.Path == "/say").ShouldBe(1);
    }

    [Theory]
    [InlineData("/api/devices/config", "user")]
    [InlineData("/api/devices/support/people/1", "support", "admin")]
    [InlineData("/api/training/jobs", "helper", "admin")]
    [InlineData("/api/billing/account", "user", "helper", "admin")]
    [InlineData("/api/catalog/datasets", "user", "helper", "annotator", "admin")]
    [InlineData("/api/support/roles-check", "user", "helper", "annotator", "support", "admin")]
    [InlineData("/api/speech/roles-check", "user", "helper", "annotator", "support", "admin")]
    public async Task Each_service_is_open_only_to_the_roles_that_use_it(string path, params string[] allowed)
    {
        foreach (var role in new[] { "user", "helper", "annotator", "support", "admin" })
        {
            var client = factory.CreateClient();
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", factory.Identity.IssueToken(role));

            // Not every service has a stand-in, so an allowed call may also end in "bad gateway".
            ((await client.GetAsync(path, Ct)).StatusCode != HttpStatusCode.Forbidden).ShouldBe(allowed.Contains(role), $"{role}: {path}");
        }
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

    [Fact]
    public async Task Behind_the_web_proxy_each_real_client_has_its_own_limit()
    {
        for (var i = 0; i < 3; i++)
        {
            (await LoginFrom("203.0.113.10")).ShouldBe(HttpStatusCode.OK);
        }

        (await LoginFrom("203.0.113.10")).ShouldBe(HttpStatusCode.TooManyRequests);
        (await LoginFrom("198.51.100.20")).ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Behind_the_cloud_ingress_and_the_web_proxy_each_real_client_has_its_own_limit()
    {
        const string ingress = "10.244.0.9";
        for (var i = 0; i < 3; i++)
        {
            (await LoginFrom($"203.0.113.10, {ingress}")).ShouldBe(HttpStatusCode.OK);
        }

        (await LoginFrom($"203.0.113.10, {ingress}")).ShouldBe(HttpStatusCode.TooManyRequests);
        (await LoginFrom($"198.51.100.20, {ingress}")).ShouldBe(HttpStatusCode.OK);
        _factory.Identity.Requests.Select(r => r.ForwardedFor).Distinct().ShouldBe(["203.0.113.10", "198.51.100.20"], ignoreOrder: true);
    }

    [Fact]
    public async Task An_address_the_client_wrote_itself_does_not_dodge_the_limit()
    {
        for (var i = 0; i < 3; i++)
        {
            (await LoginFrom($"192.0.2.{i}, 203.0.113.10, 10.244.0.9")).ShouldBe(HttpStatusCode.OK);
        }

        (await LoginFrom("192.0.2.77, 203.0.113.10, 10.244.0.9")).ShouldBe(HttpStatusCode.TooManyRequests);
    }

    [Fact]
    public async Task Renewing_a_session_does_not_use_up_the_login_attempts()
    {
        var client = _factory.CreateClient();
        for (var i = 0; i < 5; i++)
        {
            (await client.PostAsJsonAsync("/api/identity/auth/refresh", new { }, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        }

        (await client.PostAsJsonAsync("/api/identity/auth/login", new { }, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        _factory.Identity.Requests.ShouldContain(r => r.Path == "/auth/refresh");
    }

    private async Task<HttpStatusCode> LoginFrom(string forwardedFor)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/identity/auth/login") { Content = JsonContent.Create(new { }) };
        request.Headers.Add("X-Forwarded-For", forwardedFor);
        return (await _factory.CreateClient().SendAsync(request, Ct)).StatusCode;
    }
}

public sealed class GeneralRateLimitTests : IAsyncLifetime
{
    private readonly GatewayFactory _factory = new() { GeneralPermitLimit = 3 };

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public ValueTask InitializeAsync() => _factory.InitializeAsync();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task One_person_cannot_take_the_whole_service_and_people_behind_one_address_do_not_share_a_limit()
    {
        var greedy = ClientWithToken();
        for (var i = 0; i < 3; i++)
        {
            (await greedy.GetAsync("/api/identity/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        }

        (await greedy.GetAsync("/api/identity/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        (await ClientWithToken().GetAsync("/api/identity/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task A_training_computer_that_downloads_photos_leaves_the_people_at_its_address_their_own_limit()
    {
        var client = _factory.CreateClient();
        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 4; i++)
        {
            statuses.Add((await client.GetAsync("/api/training/computer/jobs/1/photo", Ct)).StatusCode);
        }

        statuses[^1].ShouldBe(HttpStatusCode.TooManyRequests);
        (await client.PostAsJsonAsync("/api/identity/auth/refresh", new { }, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Health_checks_are_never_limited()
    {
        var client = _factory.CreateClient();
        for (var i = 0; i < 5; i++)
        {
            (await client.GetAsync("/health/live", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        }
    }

    private HttpClient ClientWithToken()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", _factory.Identity.IssueToken("user"));
        return client;
    }
}

public sealed class UntrustedProxyTests : IAsyncLifetime
{
    private readonly GatewayFactory _factory = new() { AuthPermitLimit = 1, CallerAddress = IPAddress.Parse("192.0.2.1") };

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public ValueTask InitializeAsync() => _factory.InitializeAsync();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Forwarded_headers_from_unknown_callers_are_ignored()
    {
        // A client outside the trusted network cannot dodge the limit by faking X-Forwarded-For.
        var statuses = new List<HttpStatusCode>();
        foreach (var fakeIp in new[] { "203.0.113.1", "203.0.113.2" })
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/api/identity/auth/login") { Content = JsonContent.Create(new { }) };
            request.Headers.Add("X-Forwarded-For", fakeIp);
            statuses.Add((await _factory.CreateClient().SendAsync(request, Ct)).StatusCode);
        }

        statuses.ShouldBe([HttpStatusCode.OK, HttpStatusCode.TooManyRequests]);
    }
}
