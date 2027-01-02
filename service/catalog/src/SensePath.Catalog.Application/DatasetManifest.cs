using System.Text.Json;
using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

public sealed record ManifestClass(string Key, string Name);

/// <summary>A box in fractions (0..1 from the top-left corner); <see cref="Label"/> is the class key.</summary>
public sealed record ManifestBox(string Label, double X, double Y, double Width, double Height);

public sealed record ManifestImage(Guid Id, string Key, int? Width, int? Height, IReadOnlyList<ManifestBox> Boxes);

/// <summary>
/// What a trainer needs from an approved dataset, written to blob storage as JSON:
/// classes in label order and every cleaned photo with its boxes. Photos are referenced by key in
/// the same bucket, never copied.
/// </summary>
public sealed record DatasetManifest(Guid DatasetId, string Name, IReadOnlyList<ManifestClass> Classes, IReadOnlyList<ManifestImage> Images)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Everything ever written for the dataset.</summary>
    public static string FolderOf(Guid datasetId) => $"exports/{datasetId}/";

    /// <summary>A key nothing is stored under yet: a training keeps reading the manifest it was started with.</summary>
    public static string NewKey(Guid datasetId) => $"{FolderOf(datasetId)}{Guid.NewGuid()}/manifest.json";

    /// <param name="classes">In label order.</param>
    public static DatasetManifest Build(Dataset dataset, IReadOnlyList<ObjectClass> classes, IReadOnlyList<DatasetImage> images, IReadOnlyList<Annotation> annotations)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        var keys = classes.ToDictionary(c => c.Id, c => c.Key);
        var boxes = annotations.ToLookup(a => a.ImageId);
        return new DatasetManifest(
            dataset.Id,
            dataset.Name,
            [.. classes.Select(c => new ManifestClass(c.Key, c.Name))],
            [.. images
                .Where(i => i.StoredKey is not null)
                .Select(i => new ManifestImage(
                    i.Id,
                    i.StoredKey!,
                    i.Width,
                    i.Height,
                    [.. boxes[i.Id].Select(b => new ManifestBox(keys[b.ClassId], b.X, b.Y, b.Width, b.Height))]))]);
    }

    public byte[] ToJson() => JsonSerializer.SerializeToUtf8Bytes(this, Json);
}
