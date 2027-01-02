using System.Net;
using Amazon.Runtime;
using Amazon.S3;
using Microsoft.Extensions.Options;
using SensePath.Devices.Application;

namespace SensePath.Devices.Infrastructure.Storage;

public sealed class StorageOptions
{
    public const string SectionName = "Storage";

    public string ServiceUrl { get; set; } = "http://localhost:8333";

    public string AccessKey { get; set; } = string.Empty;

    public string SecretKey { get; set; } = string.Empty;

    public string Region { get; set; } = "us-east-1";
}

/// <summary>S3 adapter for built packages (SeaweedFS locally). Files are streamed through the service, so only signed-in owners and their devices get them.</summary>
public sealed class S3PackageFiles : IPackageFiles, IDisposable
{
    private readonly AmazonS3Client _client;

    public S3PackageFiles(IOptions<StorageOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var o = options.Value;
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

    public async Task<Stream?> OpenAsync(string bucket, string key, CancellationToken cancellationToken)
    {
        try
        {
            var response = await _client.GetObjectAsync(bucket, key, cancellationToken);
            return response.ResponseStream;
        }
        catch (AmazonS3Exception e) when (e.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public async Task DeleteAsync(string bucket, string key, CancellationToken cancellationToken)
    {
        try
        {
            await _client.DeleteObjectAsync(bucket, key, cancellationToken);
        }
        catch (AmazonServiceException e) when (e.StatusCode is 0 or >= HttpStatusCode.InternalServerError)
        {
            throw new HttpRequestException("Storage does not answer.", e);
        }
    }

    public void Dispose() => _client.Dispose();
}
