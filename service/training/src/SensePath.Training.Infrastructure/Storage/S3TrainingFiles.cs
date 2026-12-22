using System.Net;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.Extensions.Options;
using SensePath.Training.Application;

namespace SensePath.Training.Infrastructure.Storage;

public sealed class StorageOptions
{
    public const string SectionName = "Storage";

    public string ServiceUrl { get; set; } = "http://localhost:8333";

    /// <summary>Where trained models go; the packager reads them from here.</summary>
    public string ModelBucket { get; set; } = "training-artifacts";

    public string AccessKey { get; set; } = string.Empty;

    public string SecretKey { get; set; } = string.Empty;

    public string Region { get; set; } = "us-east-1";
}

/// <summary>S3 adapter (SeaweedFS locally) that hands files between storage and connected computers.</summary>
public sealed class S3TrainingFiles : ITrainingFiles, IDisposable
{
    private readonly AmazonS3Client _client;
    private readonly string _modelBucket;

    public S3TrainingFiles(IOptions<StorageOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var o = options.Value;
        _modelBucket = o.ModelBucket;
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

    public async Task<Stream?> OpenImageAsync(string bucket, string key, CancellationToken cancellationToken)
    {
        try
        {
            return (await _client.GetObjectAsync(bucket, key, cancellationToken)).ResponseStream;
        }
        catch (AmazonS3Exception e) when (e.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public async Task SaveModelAsync(string key, Stream content, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(content);

        // The SDK signs the body, so it must be able to read it twice. A model is about 20 MB and the server refuses
        // bodies over 30 MB, so memory is enough.
        using var body = new MemoryStream();
        await content.CopyToAsync(body, cancellationToken);
        body.Position = 0;
        await EnsureBucketAsync(cancellationToken);
        await _client.PutObjectAsync(
            new PutObjectRequest { BucketName = _modelBucket, Key = key, InputStream = body, ContentType = "application/octet-stream", AutoCloseStream = false },
            cancellationToken);
    }

    public async Task<bool> ModelExistsAsync(string key, CancellationToken cancellationToken)
    {
        try
        {
            await _client.GetObjectMetadataAsync(_modelBucket, key, cancellationToken);
            return true;
        }
        catch (AmazonS3Exception e) when (e.StatusCode == HttpStatusCode.NotFound)
        {
            return false;
        }
    }

    public async Task DeleteModelsAsync(string prefix, CancellationToken cancellationToken)
    {
        try
        {
            var files = await _client.ListObjectsV2Async(new ListObjectsV2Request { BucketName = _modelBucket, Prefix = prefix }, cancellationToken);
            foreach (var file in files.S3Objects ?? [])
            {
                await _client.DeleteObjectAsync(_modelBucket, file.Key, cancellationToken);
            }
        }
        catch (AmazonS3Exception e) when (e.ErrorCode == "NoSuchBucket")
        {
            // Nothing was trained yet.
        }
        catch (AmazonServiceException e) when (e.StatusCode is 0 or >= HttpStatusCode.InternalServerError)
        {
            throw new HttpRequestException("Storage does not answer.", e);
        }
    }

    public void Dispose() => _client.Dispose();

    /// <summary>Without a worker in the cluster nobody else has created the bucket.</summary>
    private async Task EnsureBucketAsync(CancellationToken cancellationToken)
    {
        try
        {
            await _client.PutBucketAsync(new PutBucketRequest { BucketName = _modelBucket }, cancellationToken);
        }
        catch (AmazonS3Exception e) when (e.ErrorCode is "BucketAlreadyOwnedByYou" or "BucketAlreadyExists")
        {
        }
    }
}
