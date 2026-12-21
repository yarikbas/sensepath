using SensePath.Devices.Domain;

namespace SensePath.Devices.Application;

/// <summary>Applies what other services announce: published models (training) and built packages (packager).</summary>
public sealed class PackageResults(IDevicesStore store, TimeProvider clock)
{
    public async Task ModelPublishedAsync(PublishedModel model, CancellationToken ct)
    {
        store.Upsert(model);
        await store.SaveAsync(ct);
    }

    public async Task ModelUnpublishedAsync(Guid modelId, CancellationToken ct)
    {
        var model = await store.FindModelAsync(modelId, ct);
        if (model is not null)
        {
            store.Remove(model);
            await store.SaveAsync(ct);
        }
    }

    public async Task BuiltAsync(Guid packageId, string bucket, string key, long size, string sha256, CancellationToken ct)
    {
        var package = await store.FindPackageAsync(packageId, ct);
        package?.Built(bucket, key, size, sha256, clock.GetUtcNow());
        await store.SaveAsync(ct);
    }

    public async Task FailedAsync(Guid packageId, string reason, CancellationToken ct)
    {
        var package = await store.FindPackageAsync(packageId, ct);
        package?.Fail(reason, clock.GetUtcNow());
        await store.SaveAsync(ct);
    }
}
