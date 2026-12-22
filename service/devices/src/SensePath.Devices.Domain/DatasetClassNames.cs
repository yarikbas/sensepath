namespace SensePath.Devices.Domain;

/// <summary>
/// How people call the classes of a reviewed dataset (copied from catalog.dataset-events), so the device says
/// "моя чашка" and not "my-cup".
/// </summary>
public sealed class DatasetClassNames
{
    private DatasetClassNames()
    {
    }

    public Guid DatasetId { get; private set; }

    public Guid OwnerId { get; private set; }

    /// <summary>Class key → name.</summary>
    public IReadOnlyDictionary<string, string> Names { get; private set; } = new Dictionary<string, string>();

    public static DatasetClassNames Of(Guid datasetId, Guid ownerId, IReadOnlyDictionary<string, string> names) =>
        new() { DatasetId = datasetId, OwnerId = ownerId, Names = names };

    public void Replace(IReadOnlyDictionary<string, string> names) => Names = names;
}
