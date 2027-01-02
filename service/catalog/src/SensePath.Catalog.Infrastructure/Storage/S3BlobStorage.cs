using System.Net;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.Extensions.Options;
using SensePath.Catalog.Application;

namespace SensePath.Catalog.Infrastructure.Storage;

public sealed class StorageOptions
{
    public const string SectionName = "Storage";

    /// <summary>S3 endpoint the service itself talks to, e.g. <c>http://seaweedfs:8333</c>.</summary>
    public string ServiceUrl { get; set; } = "http://localhost:8333";

    /// <summary>
    /// Endpoint the browser reaches, used in signed links, e.g. <c>http://localhost:8080</c> (the web
    /// pod's nginx forwards <c>/{bucket}/</c> to storage). Defaults to <see cref="ServiceUrl"/>.
    /// </summary>
    public string? PublicUrl { get; set; }

    public string Bucket { get; set; } = "catalog-images";

    public string AccessKey { get; set; } = string.Empty;

    public string SecretKey { get; set; } = string.Empty;

    public string Region { get; set; } = "us-east-1";
}

/// <summary>
/// S3 adapter (SeaweedFS locally; works with AWS S3 and other S3-compatible stores). Two clients:
/// one for server-side calls on the internal address and one that only signs links for the public
/// address, because a signature covers the host name the browser will use.
/// </summary>
public sealed class S3BlobStorage : IBlobStorage, IDisposable
{
    private readonly AmazonS3Client _internal;
    private readonly AmazonS3Client _signer;
    private readonly string _bucket;

    public S3BlobStorage(IOptions<StorageOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var o = options.Value;
        var credentials = new BasicAWSCredentials(o.AccessKey, o.SecretKey);
        _internal = new AmazonS3Client(credentials, Config(o.ServiceUrl, o.Region));
        _signer = new AmazonS3Client(credentials, Config(o.PublicUrl ?? o.ServiceUrl, o.Region));
        _bucket = o.Bucket;
    }

    public Uri CreateUploadUrl(string key, string contentType, TimeSpan lifetime) => Sign(new GetPreSignedUrlRequest
    {
        BucketName = _bucket,
        Key = key,
        Verb = HttpVerb.PUT,
        ContentType = contentType, // signed: an upload with another content type is refused
        Expires = DateTime.UtcNow.Add(lifetime),
    });

    public Uri CreateDownloadUrl(string key, TimeSpan lifetime) => Sign(new GetPreSignedUrlRequest
    {
        BucketName = _bucket,
        Key = key,
        Verb = HttpVerb.GET,
        Expires = DateTime.UtcNow.Add(lifetime),
    });

    public async Task<BlobInfo?> GetInfoAsync(string key, CancellationToken cancellationToken)
    {
        try
        {
            var metadata = await _internal.GetObjectMetadataAsync(_bucket, key, cancellationToken);
            return new BlobInfo(metadata.ContentLength, metadata.Headers.ContentType);
        }
        catch (AmazonS3Exception e) when (e.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public async Task DeleteAsync(string key, CancellationToken cancellationToken) =>
        await _internal.DeleteObjectAsync(_bucket, key, cancellationToken);

    public async Task DeleteFolderAsync(string folder, CancellationToken cancellationToken)
    {
        var request = new ListObjectsV2Request { BucketName = _bucket, Prefix = folder };
        ListObjectsV2Response page;
        do
        {
            page = await _internal.ListObjectsV2Async(request, cancellationToken);
            foreach (var file in page.S3Objects ?? [])
            {
                await DeleteAsync(file.Key, cancellationToken);
            }

            request.ContinuationToken = page.NextContinuationToken;
        }
        while (page.IsTruncated == true);
    }

    public async Task PutAsync(string key, byte[] content, string contentType, CancellationToken cancellationToken)
    {
        using var stream = new MemoryStream(content);
        await _internal.PutObjectAsync(new PutObjectRequest { BucketName = _bucket, Key = key, ContentType = contentType, InputStream = stream }, cancellationToken);
    }

    /// <summary>Creates the bucket when it does not exist yet.</summary>
    public async Task EnsureBucketAsync(CancellationToken cancellationToken)
    {
        try
        {
            await _internal.PutBucketAsync(new PutBucketRequest { BucketName = _bucket }, cancellationToken);
        }
        catch (AmazonS3Exception e) when (e.ErrorCode is "BucketAlreadyOwnedByYou" or "BucketAlreadyExists")
        {
        }
    }

    public void Dispose()
    {
        _internal.Dispose();
        _signer.Dispose();
    }

    private static AmazonS3Config Config(string url, string region) => new()
    {
        ServiceURL = url,
        AuthenticationRegion = region,
        ForcePathStyle = true, // http://host/bucket/key: one host name, no wildcard DNS needed
        UseHttp = url.StartsWith("http://", StringComparison.OrdinalIgnoreCase),
    };

    private Uri Sign(GetPreSignedUrlRequest request)
    {
        request.Protocol = _signer.Config.ServiceURL.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ? Protocol.HTTP : Protocol.HTTPS;
        return new Uri(_signer.GetPreSignedURL(request));
    }
}
