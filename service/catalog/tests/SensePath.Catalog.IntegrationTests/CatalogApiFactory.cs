using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Tokens;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Persistence;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Media.V1;
using SensePath.Messaging;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(SensePath.Catalog.IntegrationTests.CatalogApiFactory))]

namespace SensePath.Catalog.IntegrationTests;

/// <summary>
/// Runs the real API against a PostgreSQL container. Tokens are signed with a test RSA key whose
/// public part is served as the identity service's JWKS document.
/// </summary>
public sealed class CatalogApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private const string JwksUrl = "http://identity.test/.well-known/jwks.json";

    public const string StorageAccessKey = "catalog-test";
    private const string StorageSecretKey = "catalog-test-secret";

    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:17-alpine").Build();

    /// <summary>SeaweedFS with its S3 API (same image as the local cluster).</summary>
    private readonly IContainer _storage = new ContainerBuilder("chrislusf/seaweedfs:4.54")
        .WithCommand("server", "-s3", "-dir=/data")
        .WithEnvironment("AWS_ACCESS_KEY_ID", StorageAccessKey)
        .WithEnvironment("AWS_SECRET_ACCESS_KEY", StorageSecretKey)
        .WithPortBinding(8333, true)
        .WithWaitStrategy(Wait.ForUnixContainer().UntilHttpRequestIsSucceeded(r => r.ForPort(8333).ForPath("/").ForStatusCodeMatching(code => (int)code < 500)))
        .Build();
    private readonly RSA _rsa = RSA.Create(2048);
    private readonly RsaSecurityKey _key;

    public FakeLabelingTool Labeling { get; } = new();

    public CatalogApiFactory() => _key = new RsaSecurityKey(_rsa) { KeyId = "test-key" };

    public async ValueTask InitializeAsync()
    {
        await Task.WhenAll(_postgres.StartAsync(), _storage.StartAsync());

        // Migrations run in the background; wait until the service reports ready.
        using var client = CreateClient();
        var deadline = DateTime.UtcNow.AddSeconds(60);
        while (!(await client.GetAsync("/health/ready")).IsSuccessStatusCode)
        {
            if (DateTime.UtcNow > deadline)
            {
                throw new TimeoutException("catalog did not become ready");
            }

            await Task.Delay(200);
        }

        await ImportStarterAsync();
    }

    /// <summary>The ready-made dataset of these tests: two classes, three photos.</summary>
    public StarterFolder Starter { get; } = new();

    /// <summary>What the background job does: import, wait for media, finish.</summary>
    public async Task ImportStarterAsync()
    {
        while (!await RunStarterImportAsync())
        {
            await CleanStarterPhotosAsync();
        }
    }

    /// <summary>What media does with the photos of the ready-made dataset.</summary>
    public async Task CleanStarterPhotosAsync()
    {
        await using var scope = Services.CreateAsyncScope();
        var waiting = await scope.ServiceProvider.GetRequiredService<CatalogDb>().Set<DatasetImage>()
            .Where(i => i.DatasetId == Starter.DatasetId && i.Status == ImageStatus.Uploaded).ToListAsync();
        foreach (var image in waiting)
        {
            await CleanStarterPhotoAsync(image);
        }
    }

    public async Task<bool> RunStarterImportAsync()
    {
        await using var scope = Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<StarterImport>().RunAsync(CancellationToken.None);
    }

    private async Task CleanStarterPhotoAsync(DatasetImage image)
    {
        var blobs = Services.GetRequiredService<IBlobStorage>();
        await blobs.PutAsync($"{image.ObjectKey}.clean", [0xFF, 0xD8, 0xFF, 1], "image/jpeg", CancellationToken.None);
        await blobs.PutAsync($"{image.ObjectKey}.thumb", [0xFF, 0xD8, 0xFF, 2], "image/jpeg", CancellationToken.None);
        await DeliverAsync(
            new ImageProcessed
            {
                ImageId = image.Id.ToString(),
                DatasetId = image.DatasetId.ToString(),
                OwnerId = image.OwnerId.ToString(),
                ObjectKey = $"{image.ObjectKey}.clean",
                ContentType = "image/jpeg",
                SizeBytes = 4,
                Width = 640,
                Height = 480,
                ThumbnailKey = $"{image.ObjectKey}.thumb",
                PerceptualHash = (ulong)Random.Shared.NextInt64(),
                ProcessedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            },
            image.DatasetId.ToString());
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        await _postgres.DisposeAsync();
        await _storage.DisposeAsync();
        Starter.Dispose();
        _rsa.Dispose();
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:CatalogDb", _postgres.GetConnectionString());
        builder.UseSetting("Jwt:JwksUrl", JwksUrl);
        builder.UseSetting("Outbox:Enabled", "false"); // tests read the outbox table; nothing is sent to Kafka
        builder.UseSetting("Inbox:Enabled", "false"); // tests feed events through InboxProcessor directly
        var storageUrl = $"http://{_storage.Hostname}:{_storage.GetMappedPublicPort(8333)}";
        builder.UseSetting("Storage:ServiceUrl", storageUrl);
        builder.UseSetting("Storage:PublicUrl", storageUrl);
        builder.UseSetting("Storage:AccessKey", StorageAccessKey);
        builder.UseSetting("Storage:SecretKey", StorageSecretKey);
        builder.UseSetting("Starter:Path", Starter.Path);
        var jwk = JsonWebKeyConverter.ConvertFromRSASecurityKey(new RsaSecurityKey(_rsa.ExportParameters(false)) { KeyId = "test-key" });
        var jwks = JsonSerializer.Serialize(new { keys = new[] { new { kty = jwk.Kty, kid = jwk.Kid, use = "sig", alg = "RS256", n = jwk.N, e = jwk.E } } });
        builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<IDocumentRetriever>(new StaticDocument(JwksUrl, jwks));
            services.AddSingleton<ILabelingTool>(Labeling);
            services.Remove(services.Single(s => s.ImplementationType?.Name == "StarterImporter")); // tests import when they need to
        });
    }

    /// <summary>A client authenticated as <paramref name="userId"/> (a new user when omitted), with the roles of the people this service is for unless told otherwise.</summary>
    public HttpClient CreateClientFor(Guid? userId = null, params string[] roles)
    {
        var claims = new List<Claim> { new("sub", (userId ?? Guid.NewGuid()).ToString()), new("name", "Test User") };
        claims.AddRange((roles.Length > 0 ? roles : ["user", "helper"]).Select(r => new Claim("role", r)));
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

    /// <summary>A new user who has already agreed to the processing of their photos.</summary>
    public async Task<HttpClient> CreateUploaderAsync(Guid? userId = null)
    {
        var user = CreateClientFor(userId);
        (await user.PostAsync("/photo-consent", null)).EnsureSuccessStatusCode();
        return user;
    }

    /// <summary>What the Kafka consumer does with an event of another service.</summary>
    public async Task<InboxResult> DeliverAsync(IMessage payload, string aggregateId, string? eventId = null)
    {
        var envelope = new EventEnvelope
        {
            EventId = string.IsNullOrEmpty(eventId) ? Guid.NewGuid().ToString() : eventId,
            EventType = payload.Descriptor.FullName,
            AggregateId = aggregateId,
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(payload),
        }.ToByteArray();
        await using var scope = Services.CreateAsyncScope();
        var processor = new InboxProcessor<CatalogDb>(
            scope.ServiceProvider.GetRequiredService<CatalogDb>(),
            scope.ServiceProvider,
            scope.ServiceProvider.GetRequiredService<EventHandlerRegistry>(),
            "catalog",
            TimeProvider.System);
        return await processor.ProcessAsync(envelope, CancellationToken.None);
    }

    /// <summary>What the background job does every minute.</summary>
    public async Task CleanLeftoversAsync()
    {
        await using var scope = Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<Leftovers>().CleanAsync(CancellationToken.None);
    }

    private sealed class StaticDocument(string address, string json) : IDocumentRetriever
    {
        public Task<string> GetDocumentAsync(string address1, CancellationToken cancel) =>
            address1 == address ? Task.FromResult(json) : throw new InvalidOperationException($"Unexpected document {address1}");
    }
}
