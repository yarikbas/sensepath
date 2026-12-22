using System.Text.Json;
using Microsoft.Extensions.Options;
using SensePath.Catalog.Application;

namespace SensePath.Catalog.Infrastructure.Starter;

public sealed class StarterOptions
{
    public const string SectionName = "Starter";

    /// <summary>Folder with <c>starter.json</c> and <c>photos/</c>; by default <c>starter</c> next to the program (the container image has it).</summary>
    public string? Path { get; set; }
}

/// <summary>Reads the ready-made dataset from the folder that comes with the release.</summary>
internal sealed class StarterFiles : IStarterContent
{
    private readonly string _folder;
    private readonly Lazy<StarterContent?> _content;

    public StarterFiles(IOptions<StarterOptions> options)
    {
        _folder = string.IsNullOrWhiteSpace(options.Value.Path) ? Path.Combine(AppContext.BaseDirectory, "starter") : options.Value.Path;
        _content = new(Load);
    }

    public StarterContent? Content => _content.Value;

    public Task<byte[]> ReadPhotoAsync(StarterPhoto photo, CancellationToken cancellationToken) =>
        File.ReadAllBytesAsync(Path.Combine(_folder, "photos", photo.File), cancellationToken);

    private StarterContent? Load()
    {
        var file = Path.Combine(_folder, "starter.json");
        return File.Exists(file) ? JsonSerializer.Deserialize<StarterContent>(File.ReadAllBytes(file), JsonSerializerOptions.Web) : null;
    }
}
