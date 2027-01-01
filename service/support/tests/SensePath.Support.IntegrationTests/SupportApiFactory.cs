using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Tokens;
using SensePath.Contracts.Common.V1;
using SensePath.Messaging;
using SensePath.Support.Infrastructure.Persistence;
using Testcontainers.PostgreSql;

// One database for all the tests, and some of them count its tickets: they take turns.
[assembly: Xunit.v3.Parallelization(Mode = Xunit.Sdk.ParallelMode.None)]
[assembly: AssemblyFixture(typeof(SensePath.Support.IntegrationTests.SupportApiFactory))]

namespace SensePath.Support.IntegrationTests;

/// <summary>
/// Runs the real API against a PostgreSQL container; the service has no Kafka. Tokens are signed with a test RSA key whose
/// public part is served as the identity service's JWKS document.
/// </summary>
public sealed class SupportApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private const string JwksUrl = "http://identity.test/.well-known/jwks.json";

    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:17-alpine").Build();

    private readonly RSA _rsa = RSA.Create(2048);
    private readonly RsaSecurityKey _key;

    public SupportApiFactory() => _key = new RsaSecurityKey(_rsa) { KeyId = "test-key" };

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
                throw new TimeoutException("support did not become ready");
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
        builder.UseSetting("ConnectionStrings:SupportDb", _postgres.GetConnectionString());
        builder.UseSetting("Jwt:JwksUrl", JwksUrl);
        builder.UseSetting("Inbox:Enabled", "false"); // tests feed events through InboxProcessor directly
        builder.UseSetting("Outbox:Enabled", "false"); // tests read the outbox table; nothing is sent to Kafka
        var jwk = JsonWebKeyConverter.ConvertFromRSASecurityKey(new RsaSecurityKey(_rsa.ExportParameters(false)) { KeyId = "test-key" });
        var jwks = JsonSerializer.Serialize(new { keys = new[] { new { kty = jwk.Kty, kid = jwk.Kid, use = "sig", alg = "RS256", n = jwk.N, e = jwk.E } } });
        builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<IDocumentRetriever>(new StaticDocument(JwksUrl, jwks));
        });
    }

    /// <summary>A client authenticated as <paramref name="userId"/> (a new user when omitted), with the roles of the people this service is for unless told otherwise.</summary>
    public HttpClient CreateClientFor(Guid? userId = null, params string[] roles)
    {
        var claims = new List<Claim> { new("sub", (userId ?? Guid.NewGuid()).ToString()), new("name", "Test User") };
        claims.AddRange((roles.Length > 0 ? roles : ["user"]).Select(r => new Claim("role", r)));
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

    /// <summary>An event of the identity service, as it comes from Kafka.</summary>
    public async Task DeliverAsync(IMessage message, Guid userId)
    {
        ArgumentNullException.ThrowIfNull(message);
        var envelope = new EventEnvelope
        {
            EventId = Guid.NewGuid().ToString(),
            EventType = message.Descriptor.FullName,
            AggregateId = userId.ToString(),
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(message),
        }.ToByteArray();
        await using var scope = Services.CreateAsyncScope();
        var processor = new InboxProcessor<SupportDb>(
            scope.ServiceProvider.GetRequiredService<SupportDb>(),
            scope.ServiceProvider,
            scope.ServiceProvider.GetRequiredService<EventHandlerRegistry>(),
            "support",
            TimeProvider.System);
        (await processor.ProcessAsync(envelope, TestContext.Current.CancellationToken)).ShouldBe(InboxResult.Handled);
    }

    private sealed class StaticDocument(string address, string json) : IDocumentRetriever
    {
        public Task<string> GetDocumentAsync(string address1, CancellationToken cancel) =>
            address1 == address ? Task.FromResult(json) : throw new InvalidOperationException($"Unexpected document {address1}");
    }
}
