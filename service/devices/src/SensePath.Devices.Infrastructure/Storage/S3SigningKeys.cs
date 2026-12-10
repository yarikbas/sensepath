using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.Extensions.Options;
using SensePath.Devices.Application;
using SensePath.Devices.Infrastructure.Events;

namespace SensePath.Devices.Infrastructure.Storage;

/// <summary>Reads the packager's public keys (<c>keys/&lt;key id&gt;.pem</c> in the package bucket).</summary>
public sealed class S3SigningKeys : ISigningKeys, IDisposable
{
    private const string Prefix = "keys/";
    private const string Suffix = ".pem";

    private readonly AmazonS3Client _client;
    private readonly string _bucket;

    public S3SigningKeys(IOptions<StorageOptions> storage, IOptions<PackagingOptions> packaging)
    {
        ArgumentNullException.ThrowIfNull(storage);
        ArgumentNullException.ThrowIfNull(packaging);
        var o = storage.Value;
        _bucket = packaging.Value.PackageBucket;
        _client = new AmazonS3Client(
            new BasicAWSCredentials(o.AccessKey, o.SecretKey),
            new AmazonS3Config
            {
                ServiceURL = o.ServiceUrl,
                ForcePathStyle = true,
                AuthenticationRegion = o.Region,
                UseHttp = o.ServiceUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase),
            });
    }

    public async Task<IReadOnlyList<SigningKey>> ListAsync(CancellationToken cancellationToken)
    {
        ListObjectsV2Response listing;
        try
        {
            listing = await _client.ListObjectsV2Async(new ListObjectsV2Request { BucketName = _bucket, Prefix = Prefix }, cancellationToken);
        }
        catch (AmazonS3Exception e) when (e.StatusCode == System.Net.HttpStatusCode.NotFound)
        {
            return []; // the packager has not started yet
        }

        var keys = new List<SigningKey>();
        foreach (var item in (listing.S3Objects ?? []).Where(o => o.Key.EndsWith(Suffix, StringComparison.Ordinal)))
        {
            using var response = await _client.GetObjectAsync(_bucket, item.Key, cancellationToken);
            using var reader = new StreamReader(response.ResponseStream);
            var keyId = item.Key[Prefix.Length..^Suffix.Length];
            keys.Add(new SigningKey(keyId, await reader.ReadToEndAsync(cancellationToken)));
        }

        return keys;
    }

    public void Dispose() => _client.Dispose();
}
