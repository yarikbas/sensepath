using System.Collections.Concurrent;
using System.Text.Json;
using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>
/// The photos a dataset consists of. Some of them may lie in the folder of another dataset: catalog gives a person the
/// photos that others have published without copying them. A computer asks for every photo on its own, so the list of a
/// version of a dataset is read once.
/// </summary>
public sealed class ManifestPhotos(ITrainingFiles files)
{
    private const int Kept = 32;

    private readonly ConcurrentDictionary<(Guid, DateTimeOffset), IReadOnlySet<string>> _keys = new();

    public async Task<bool> ContainsAsync(TrainableDataset dataset, string key, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        var version = (dataset.DatasetId, dataset.ReadyAt);
        if (!_keys.TryGetValue(version, out var keys))
        {
            keys = await ReadAsync(dataset, ct);
            if (_keys.Count >= Kept)
            {
                _keys.Clear();
            }

            _keys[version] = keys;
        }

        return keys.Contains(key);
    }

    private async Task<IReadOnlySet<string>> ReadAsync(TrainableDataset dataset, CancellationToken ct)
    {
        await using var content = await files.OpenImageAsync(dataset.Bucket, dataset.ManifestKey, ct)
            ?? throw new NotFoundException("Manifest not found.");
        var manifest = await JsonSerializer.DeserializeAsync<Manifest>(content, JsonSerializerOptions.Web, ct);
        return (manifest?.Images ?? []).Select(i => i.Key).OfType<string>().ToHashSet(StringComparer.Ordinal);
    }

    private sealed record Manifest(IReadOnlyList<Photo>? Images);

    private sealed record Photo(string? Key);
}
