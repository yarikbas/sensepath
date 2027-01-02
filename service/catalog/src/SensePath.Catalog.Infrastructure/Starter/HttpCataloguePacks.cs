using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Extensions.Options;
using SensePath.Catalog.Application;

namespace SensePath.Catalog.Infrastructure.Starter;

public sealed class CataloguePackOptions
{
    public const string SectionName = "CataloguePacks";

    /// <summary>Folder on the web with <c>packs.json</c> and the archives it names. Empty: no packs.</summary>
    public string? Url { get; set; }

    /// <summary>Only for a closed folder.</summary>
    public string? Token { get; set; }
}

/// <summary>Packs in a folder on the web (a Hugging Face dataset). Takes single photos out of its archives by range requests.</summary>
internal sealed class HttpCataloguePacks(IHttpClientFactory http, IOptions<CataloguePackOptions> options) : ICataloguePacks
{
    public const string HttpClientName = "catalogue-packs";

    private IReadOnlyList<StarterContent>? _packs;

    public async Task<IReadOnlyList<StarterContent>> AllAsync(CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(options.Value.Url))
        {
            return [];
        }

        if (_packs is null)
        {
            using var response = await GetAsync("packs.json", null, cancellationToken);
            _packs = await response.Content.ReadFromJsonAsync<IReadOnlyList<StarterContent>>(JsonSerializerOptions.Web, cancellationToken);
        }

        return _packs ?? [];
    }

    public async Task<byte[]> ReadPhotoAsync(StarterPhoto photo, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(photo);
        var place = photo.Place ?? throw new InvalidDataException($"Photo {photo.Id} names no archive.");
        using var response = await GetAsync(place.Archive, new RangeHeaderValue(place.Offset, place.Offset + place.Length - 1), cancellationToken);
        if (response.StatusCode != System.Net.HttpStatusCode.PartialContent)
        {
            throw new InvalidDataException($"{place.Archive} cannot be read in pieces.");
        }

        var bytes = await response.Content.ReadAsByteArrayAsync(cancellationToken);
        return Convert.ToHexStringLower(SHA256.HashData(bytes)) == place.Sha256
            ? bytes
            : throw new InvalidDataException($"Photo {photo.Id} differs from the one in packs.json.");
    }

    private async Task<HttpResponseMessage> GetAsync(string file, RangeHeaderValue? range, CancellationToken ct)
    {
        using var client = http.CreateClient(HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Get, $"{options.Value.Url!.TrimEnd('/')}/{file}");
        request.Headers.Range = range;
        if (!string.IsNullOrWhiteSpace(options.Value.Token))
        {
            request.Headers.Authorization = new("Bearer", options.Value.Token);
        }

        var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        try
        {
            return response.EnsureSuccessStatusCode();
        }
        catch
        {
            response.Dispose();
            throw;
        }
    }
}
