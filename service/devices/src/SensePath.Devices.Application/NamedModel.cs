using SensePath.Devices.Domain;

namespace SensePath.Devices.Application;

/// <summary>
/// A model with the names its owner gave to the classes. Catalog shows personal classes only to their owner, so
/// without these names another person would hear "my-cup".
/// </summary>
public sealed class NamedModel(PublishedModel model, IReadOnlyDictionary<string, string> datasetNames)
{
    public PublishedModel Model { get; } = model;

    /// <summary>Class key → name, only for the classes the model knows.</summary>
    public IReadOnlyDictionary<string, string> ClassNames { get; } =
        datasetNames.Where(n => model.Labels.Contains(n.Key)).ToDictionary();
}
