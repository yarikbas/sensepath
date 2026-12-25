using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;
using SensePath.Catalog.Application;
using SensePath.Catalog.Infrastructure.Storage;

namespace SensePath.Catalog.Infrastructure.Labeling;

public sealed class LabelStudioOptions
{
    public const string SectionName = "LabelStudio";

    /// <summary>API address catalog calls, e.g. <c>http://label-studio:8080</c>.</summary>
    public string Url { get; set; } = "http://localhost:8090";

    /// <summary>Address people open in the browser, e.g. <c>http://localhost:8090</c>. Defaults to <see cref="Url"/>.</summary>
    public string? PublicUrl { get; set; }

    /// <summary>API token of the Label Studio account catalog acts as.</summary>
    public string Token { get; set; } = string.Empty;

    /// <summary>S3 endpoint as Label Studio reaches it, e.g. <c>http://seaweedfs:8333</c>.</summary>
    public string StorageUrl { get; set; } = "http://seaweedfs:8333";

    /// <summary>
    /// Label Studio's own storage key. It can only read the photo bucket: every project keeps the key, and catalog's
    /// key can delete and replace the files of all services.
    /// </summary>
    public string StorageAccessKey { get; set; } = string.Empty;

    public string StorageSecretKey { get; set; } = string.Empty;
}

/// <summary>
/// Label Studio adapter (open-source edition, REST API). One project per dataset. Tasks point at the
/// cleaned photos as <c>s3://bucket/key</c>; the project gets a read connection to our storage and
/// Label Studio streams the photos itself (no signed links that could expire while people label).
/// </summary>
public sealed class LabelStudioTool : ILabelingTool
{
    /// <summary>Kept in one place: the cluster and the tests run the same version.</summary>
    public const string Image = "heartexlabs/label-studio:1.23.2";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly HttpClient _http;
    private readonly LabelStudioOptions _options;
    private readonly StorageOptions _storage;

    public LabelStudioTool(HttpClient http, IOptions<LabelStudioOptions> options, IOptions<StorageOptions> storage)
    {
        ArgumentNullException.ThrowIfNull(http);
        _http = http;
        _options = options.Value;
        _storage = storage.Value;
        _http.BaseAddress = new Uri(_options.Url.TrimEnd('/') + "/");
        _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Token", _options.Token);
    }

    public async Task<string> CreateProjectAsync(string title, IReadOnlyList<LabelClass> classes, CancellationToken cancellationToken)
    {
        var created = await SendAsync<IdOnly>(HttpMethod.Post, "api/projects", new { title, label_config = LabelConfig(classes) }, cancellationToken);
        var project = created.Id.ToString(System.Globalization.CultureInfo.InvariantCulture);
        try
        {
            await SendAsync<IdOnly>(HttpMethod.Post, "api/storages/s3", new
            {
                project = created.Id,
                title = "SensePath photos",
                bucket = _storage.Bucket,
                use_blob_urls = true,
                presign = false,
                s3_endpoint = _options.StorageUrl,
                aws_access_key_id = _options.StorageAccessKey,
                aws_secret_access_key = _options.StorageSecretKey,
                region_name = _storage.Region,
            }, cancellationToken);
        }
        catch
        {
            await DeleteProjectAsync(project, CancellationToken.None);
            throw;
        }

        return project;
    }

    public async Task AddImagesAsync(string projectId, IReadOnlyList<LabelingImage> images, CancellationToken cancellationToken)
    {
        var tasks = images.Select(i => new
        {
            data = new { image = $"s3://{_storage.Bucket}/{i.StorageKey}", image_id = i.ImageId },
            annotations = i.Boxes.Count == 0 ? [] : new[] { new { result = i.Boxes.Select((b, n) => ToRegion(i, b, n)) } },
        });
        await SendAsync<JsonElement>(HttpMethod.Post, $"api/projects/{Uri.EscapeDataString(projectId)}/import", tasks, cancellationToken);
    }

    public async Task<IReadOnlyList<LabeledImage>> GetLabelsAsync(string projectId, CancellationToken cancellationToken)
    {
        var tasks = await SendAsync<ExportedTask[]>(HttpMethod.Get, $"api/projects/{Uri.EscapeDataString(projectId)}/export?exportType=JSON&download_all_tasks=true", null, cancellationToken);
        return [.. tasks.Select(ToLabels)];
    }

    public Uri ProjectUrl(string projectId) =>
        new($"{(_options.PublicUrl ?? _options.Url).TrimEnd('/')}/projects/{Uri.EscapeDataString(projectId)}/data");

    public async Task DeleteProjectAsync(string projectId, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, new Uri($"api/projects/{Uri.EscapeDataString(projectId)}", UriKind.Relative));
        using var response = await SendRawAsync(request, cancellationToken);
        if (response.StatusCode != HttpStatusCode.NotFound)
        {
            await EnsureSuccessAsync(response, cancellationToken);
        }
    }

    /// <summary>
    /// Boxes only, no rotation (training uses upright boxes). The label value is the class key so it
    /// maps straight back; the header tells annotators what each key means.
    /// </summary>
    internal static string LabelConfig(IReadOnlyList<LabelClass> classes)
    {
        var xml = new StringBuilder("<View>");
        xml.Append("<Header value=\"").Append(Escape(string.Join(", ", classes.Select(c => $"{c.Key}: {c.Name}")))).Append("\"/>");
        xml.Append("<Image name=\"image\" value=\"$image\" zoom=\"true\"/>");
        xml.Append("<RectangleLabels name=\"label\" toName=\"image\" canRotate=\"false\">");
        foreach (var c in classes)
        {
            xml.Append("<Label value=\"").Append(Escape(c.Key)).Append("\" hint=\"").Append(Escape(c.Name)).Append("\"/>");
        }

        return xml.Append("</RectangleLabels></View>").ToString();
    }

    private static string Escape(string text) => SecurityElement.Escape(text);

    /// <summary>The latest submitted (not skipped) annotation counts; Label Studio uses percent, we use fractions.</summary>
    private static LabeledImage ToLabels(ExportedTask task)
    {
        var latest = task.Annotations?.Where(a => !a.WasCancelled).MaxBy(a => a.Id);
        var boxes = latest?.Result?
            .Where(r => r.Type == "rectanglelabels" && r.Value?.RectangleLabels is [_, ..])
            .Select(r => new LabelBox(r.Value!.RectangleLabels![0], r.Value.X / 100, r.Value.Y / 100, r.Value.Width / 100, r.Value.Height / 100))
            .ToList() ?? [];
        return new LabeledImage(task.Data.ImageId, latest is not null, boxes);
    }

    /// <summary>The names are those of <see cref="LabelConfig"/>.</summary>
    private static object ToRegion(LabelingImage image, LabelBox box, int number) => new
    {
        id = $"box-{number + 1}",
        type = "rectanglelabels",
        from_name = "label",
        to_name = "image",
        original_width = image.Width,
        original_height = image.Height,
        image_rotation = 0,
        value = new { x = box.X * 100, y = box.Y * 100, width = box.Width * 100, height = box.Height * 100, rotation = 0, rectanglelabels = new[] { box.ClassKey } },
    };

    private async Task<T> SendAsync<T>(HttpMethod method, string path, object? body, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(method, new Uri(path, UriKind.Relative));
        if (body is not null)
        {
            // Buffered with a length: Label Studio's server ignores chunked request bodies.
            request.Content = new StringContent(JsonSerializer.Serialize(body, Json), Encoding.UTF8, "application/json");
        }

        using var response = await SendRawAsync(request, cancellationToken);
        await EnsureSuccessAsync(response, cancellationToken);
        return (await response.Content.ReadFromJsonAsync<T>(Json, cancellationToken))!;
    }

    private async Task<HttpResponseMessage> SendRawAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        try
        {
            return await _http.SendAsync(request, cancellationToken);
        }
        catch (HttpRequestException e)
        {
            throw new LabelingUnavailableException($"Label Studio is unreachable: {e.Message}");
        }
    }

    private static async Task EnsureSuccessAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        if (!response.IsSuccessStatusCode)
        {
            var detail = await response.Content.ReadAsStringAsync(cancellationToken);
            throw new LabelingUnavailableException($"Label Studio answered {(int)response.StatusCode}: {detail[..Math.Min(detail.Length, 300)]}");
        }
    }

    private sealed record IdOnly(int Id);

    private sealed record ExportedTask(TaskData Data, IReadOnlyList<ExportedAnnotation>? Annotations);

    private sealed record TaskData([property: JsonPropertyName("image_id")] Guid ImageId);

    private sealed record ExportedAnnotation(int Id, [property: JsonPropertyName("was_cancelled")] bool WasCancelled, IReadOnlyList<RegionResult>? Result);

    private sealed record RegionResult(string Type, RegionValue? Value);

    private sealed record RegionValue(double X, double Y, double Width, double Height, IReadOnlyList<string>? RectangleLabels);
}
