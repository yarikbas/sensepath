using System.Text.Json;
using SensePath.Catalog.Application;

namespace SensePath.Catalog.IntegrationTests;

/// <summary>A small ready-made dataset on disk, like the one that comes with a release.</summary>
public sealed class StarterFolder : IDisposable
{
    public StarterFolder()
    {
        Directory.CreateDirectory(System.IO.Path.Combine(Path, "photos"));
        Photos = [Photo("keys.jpg", Box("keys")), Photo("keys-and-cup.jpg", Box("keys"), Box("cup")), Photo("cup.jpg", Box("cup"))];
        Write(new StarterContent(DatasetId, "Побутові речі", "Для тестів", [new("cup", "Чашка"), new("keys", "Ключі")], Photos));
    }

    public string Path { get; } = Directory.CreateTempSubdirectory("starter").FullName;

    public Guid DatasetId { get; } = Guid.NewGuid();

    public IReadOnlyList<StarterPhoto> Photos { get; }

    public static ManifestBox Box(string label) => new(label, 0.1, 0.2, 0.3, 0.4);

    public StarterPhoto Photo(string file, params ManifestBox[] boxes)
    {
        File.WriteAllBytes(System.IO.Path.Combine(Path, "photos", file), [0xFF, 0xD8, 0xFF, (byte)file.Length]);
        return new StarterPhoto(Guid.NewGuid(), file, boxes, "Open Images", "Автор", new Uri("https://example.org/photo"), "CC BY 2.0", new Uri("https://creativecommons.org/licenses/by/2.0/"));
    }

    public void Write(StarterContent content) =>
        File.WriteAllBytes(System.IO.Path.Combine(Path, "starter.json"), JsonSerializer.SerializeToUtf8Bytes(content, JsonSerializerOptions.Web));

    public void Dispose() => Directory.Delete(Path, recursive: true);
}
