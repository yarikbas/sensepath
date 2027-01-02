namespace SensePath.Catalog.Application;

/// <summary>
/// Brings the packs into the catalogue, one after another: the next starts when media has cleaned the photos of the one
/// before. So new things appear pack by pack, and people's own photos never wait behind thousands of others.
/// </summary>
public sealed class CataloguePackImport(ICataloguePacks packs, StarterImport import)
{
    /// <returns><c>true</c> when every pack is in place or this installation has none.</returns>
    public async Task<bool> RunAsync(CancellationToken ct)
    {
        foreach (var pack in await packs.AllAsync(ct))
        {
            if (!await import.BringAsync(pack, packs.ReadPhotoAsync, announce: false, ct))
            {
                return false;
            }
        }

        return true;
    }
}
