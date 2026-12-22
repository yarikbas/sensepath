using System.Net.Http.Headers;
using System.Text;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using DotNet.Testcontainers.Networks;
using Microsoft.Extensions.Options;
using SensePath.Catalog.Infrastructure.Labeling;
using SensePath.Catalog.Infrastructure.Storage;

namespace SensePath.Catalog.IntegrationTests.LabelStudio;

/// <summary>
/// The real Label Studio (same image as the local cluster) next to SeaweedFS on one Docker network,
/// so Label Studio reads photos from storage the way it does in the cluster.
/// </summary>
public sealed class LabelStudioFixture : IAsyncLifetime
{
    public const string Token = "0123456789abcdef0123456789abcdef01234567";
    private const string Bucket = "labeling-test";
    private const string AccessKey = "labeling";
    private const string SecretKey = "labeling-secret";
    private const string ReadAccessKey = "label-studio";
    private const string ReadSecretKey = "label-studio-secret";

    /// <summary>The same rights as in the cluster (service/deploy/helm/sensepath/templates/seaweedfs.yaml).</summary>
    private const string StorageUsers = $$"""
        {"identities":[{"name":"label-studio","credentials":[{"accessKey":"{{ReadAccessKey}}","secretKey":"{{ReadSecretKey}}"}],"actions":["Read:{{Bucket}}","List:{{Bucket}}"]}]}
        """;

    private readonly INetwork _network = new NetworkBuilder().Build();
    private IContainer _storage = null!;
    private IContainer _labelStudio = null!;

    public LabelStudioTool Tool { get; private set; } = null!;

    public HttpClient Api { get; private set; } = null!;

    public AmazonS3Client Storage { get; private set; } = null!;

    public async ValueTask InitializeAsync()
    {
        await _network.CreateAsync();
        _storage = new ContainerBuilder("chrislusf/seaweedfs:4.54")
            .WithNetwork(_network)
            .WithNetworkAliases("seaweedfs")
            .WithResourceMapping(Encoding.UTF8.GetBytes(StorageUsers), FilePath.Of("/etc/seaweedfs/s3.json"))
            .WithCommand("server", "-s3", "-s3.config=/etc/seaweedfs/s3.json", "-dir=/data")
            .WithEnvironment("AWS_ACCESS_KEY_ID", AccessKey)
            .WithEnvironment("AWS_SECRET_ACCESS_KEY", SecretKey)
            .WithPortBinding(8333, true)
            .WithWaitStrategy(Wait.ForUnixContainer().UntilHttpRequestIsSucceeded(r => r.ForPort(8333).ForPath("/").ForStatusCodeMatching(code => (int)code < 500)))
            .Build();
        _labelStudio = new ContainerBuilder(LabelStudioTool.Image)
            .WithNetwork(_network)
            .WithEnvironment("LABEL_STUDIO_USERNAME", "admin@sensepath.test")
            .WithEnvironment("LABEL_STUDIO_PASSWORD", "sensepath-test")
            .WithEnvironment("LABEL_STUDIO_USER_TOKEN", Token)
            .WithEnvironment("LABEL_STUDIO_ENABLE_LEGACY_API_TOKEN", "true")
            .WithEnvironment("SSRF_PROTECTION_ENABLED", "false")
            .WithPortBinding(8080, true)
            .WithWaitStrategy(Wait.ForUnixContainer().UntilHttpRequestIsSucceeded(r => r.ForPort(8080).ForPath("/health"), w => w.WithTimeout(TimeSpan.FromMinutes(4))))
            .Build();
        await Task.WhenAll(_storage.StartAsync(), _labelStudio.StartAsync());

        Storage = new AmazonS3Client(new BasicAWSCredentials(AccessKey, SecretKey), new AmazonS3Config
        {
            ServiceURL = $"http://{_storage.Hostname}:{_storage.GetMappedPublicPort(8333)}",
            ForcePathStyle = true,
            AuthenticationRegion = "us-east-1",
        });
        await Storage.PutBucketAsync(Bucket);

        var url = new Uri($"http://{_labelStudio.Hostname}:{_labelStudio.GetMappedPublicPort(8080)}");
        Api = new HttpClient { BaseAddress = url };
        Api.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Token", Token);
        Tool = new LabelStudioTool(
            new HttpClient(),
            Options.Create(new LabelStudioOptions { Url = url.ToString(), PublicUrl = "http://localhost:8090", Token = Token, StorageUrl = "http://seaweedfs:8333", StorageAccessKey = ReadAccessKey, StorageSecretKey = ReadSecretKey }),
            Options.Create(new StorageOptions { Bucket = Bucket, AccessKey = AccessKey, SecretKey = SecretKey }));
    }

    public async Task PutPhotoAsync(string key) =>
        await Storage.PutObjectAsync(new PutObjectRequest
        {
            BucketName = Bucket,
            Key = key,
            ContentType = "image/jpeg",
            InputStream = new MemoryStream([0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10, (byte)'J', (byte)'F', (byte)'I', (byte)'F', 0, 0xFF, 0xD9]),
        });

    public async ValueTask DisposeAsync()
    {
        Api?.Dispose();
        Storage?.Dispose();
        await _labelStudio.DisposeAsync();
        await _storage.DisposeAsync();
        await _network.DisposeAsync();
    }
}
