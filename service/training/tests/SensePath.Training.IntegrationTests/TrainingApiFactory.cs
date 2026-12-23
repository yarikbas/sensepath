using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Tokens;
using SensePath.Training.Application;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(SensePath.Training.IntegrationTests.TrainingApiFactory))]

namespace SensePath.Training.IntegrationTests;

/// <summary>
/// Runs the real API against a PostgreSQL container; Kafka is not needed (outbox rows are read, inbox events are fed directly). Tokens are signed with a test RSA key whose
/// public part is served as the identity service's JWKS document.
/// </summary>
public sealed class TrainingApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private const string JwksUrl = "http://identity.test/.well-known/jwks.json";

    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:17-alpine").Build();

    private readonly RSA _rsa = RSA.Create(2048);
    private readonly RsaSecurityKey _key;

    public TrainingApiFactory() => _key = new RsaSecurityKey(_rsa) { KeyId = "test-key" };

    public async ValueTask InitializeAsync()
    {
        await _postgres.StartAsync();

        // Migrations run in the background; wait until the service reports ready.
        using var client = CreateClient();
        var deadline = DateTime.UtcNow.AddSeconds(60);
        while (!(await client.GetAsync("/health/ready")).IsSuccessStatusCode)
        {
            if (DateTime.UtcNow > deadline)
            {
                throw new TimeoutException("training did not become ready");
            }

            await Task.Delay(200);
        }
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        await _postgres.DisposeAsync();
        _rsa.Dispose();
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:TrainingDb", _postgres.GetConnectionString());
        builder.UseSetting("Jwt:JwksUrl", JwksUrl);
        builder.UseSetting("Outbox:Enabled", "false"); // tests read the outbox table; nothing is sent to Kafka
        builder.UseSetting("Inbox:Enabled", "false"); // tests feed events through InboxProcessor directly
        var jwk = JsonWebKeyConverter.ConvertFromRSASecurityKey(new RsaSecurityKey(_rsa.ExportParameters(false)) { KeyId = "test-key" });
        var jwks = JsonSerializer.Serialize(new { keys = new[] { new { kty = jwk.Kty, kid = jwk.Kid, use = "sig", alg = "RS256", n = jwk.N, e = jwk.E } } });
        builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<IDocumentRetriever>(new StaticDocument(JwksUrl, jwks));
            services.RemoveAll<IEntitlements>();
            services.AddSingleton<IEntitlements>(Entitlements);
            services.RemoveAll<ITrainingFiles>();
            services.AddSingleton<ITrainingFiles>(Files);
        });
    }

    /// <summary>Billing stand-in: users whose subscription ended.</summary>
    public MemoryEntitlements Entitlements { get; } = new();

    /// <summary>Storage stand-in: the S3 adapter itself is a thin wrapper over the AWS SDK.</summary>
    public MemoryFiles Files { get; } = new();

    /// <summary>The program on a connected computer: it has the key from the site and no user account.</summary>
    public HttpClient CreateClientForComputer(string key)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Computer", key);
        return client;
    }

    /// <summary>A client authenticated as <paramref name="userId"/> (a new user when omitted), with the roles of the people this service is for unless told otherwise.</summary>
    public HttpClient CreateClientFor(Guid? userId = null, params string[] roles)
    {
        var claims = new List<Claim> { new("sub", (userId ?? Guid.NewGuid()).ToString()), new("name", "Test User") };
        claims.AddRange((roles.Length > 0 ? roles : ["helper"]).Select(r => new Claim("role", r)));
        var token = new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
            issuer: "sensepath-identity",
            audience: "sensepath",
            claims: claims,
            expires: DateTime.UtcNow.AddMinutes(5),
            signingCredentials: new SigningCredentials(_key, SecurityAlgorithms.RsaSha256)));
        var client = CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private sealed class StaticDocument(string address, string json) : IDocumentRetriever
    {
        public Task<string> GetDocumentAsync(string address1, CancellationToken cancel) =>
            address1 == address ? Task.FromResult(json) : throw new InvalidOperationException($"Unexpected document {address1}");
    }

    public sealed class MemoryEntitlements : IEntitlements
    {
        private readonly System.Collections.Concurrent.ConcurrentDictionary<Guid, bool> _expired = new();

        public void Expire(Guid userId) => _expired[userId] = true;

        public Task<bool> IsActiveAsync(Guid userId, CancellationToken cancellationToken) => Task.FromResult(!_expired.ContainsKey(userId));
    }

    public sealed class MemoryFiles : ITrainingFiles
    {
        public System.Collections.Concurrent.ConcurrentDictionary<string, byte[]> Images { get; } = new();

        public System.Collections.Concurrent.ConcurrentDictionary<string, byte[]> Models { get; } = new();

        /// <summary>Storage does not answer.</summary>
        public bool IsDown { get; set; }

        /// <summary>Happens once in the middle of the next upload.</summary>
        public Func<Task>? WhileSaving { get; set; }

        public Task<Stream?> OpenImageAsync(string bucket, string key, CancellationToken cancellationToken) =>
            Task.FromResult<Stream?>(Images.TryGetValue($"{bucket}/{key}", out var bytes) ? new MemoryStream(bytes) : null);

        public async Task SaveModelAsync(string key, Stream content, CancellationToken cancellationToken)
        {
            using var copy = new MemoryStream();
            await content.CopyToAsync(copy, cancellationToken);
            var during = WhileSaving;
            WhileSaving = null;
            await (during?.Invoke() ?? Task.CompletedTask);
            Models[key] = copy.ToArray();
        }

        public Task<bool> ModelExistsAsync(string key, CancellationToken cancellationToken) => Task.FromResult(Models.ContainsKey(key));

        public Task DeleteModelsAsync(string prefix, CancellationToken cancellationToken)
        {
            if (IsDown)
            {
                throw new HttpRequestException("Storage is down.");
            }

            foreach (var key in Models.Keys.Where(k => k.StartsWith(prefix, StringComparison.Ordinal)))
            {
                Models.TryRemove(key, out _);
            }

            return Task.CompletedTask;
        }
    }
}
