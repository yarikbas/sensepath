using SensePath.Devices.Domain;

namespace SensePath.Devices.Application;

/// <summary>What a request must meet before anything changes.</summary>
internal static class Rules
{
    public static async Task RequireAsync(this IEntitlements entitlements, Guid userId, CancellationToken ct)
    {
        if (!await entitlements.IsActiveAsync(userId, ct))
        {
            throw new DomainException("SubscriptionRequired", "The trial or subscription has ended. The device keeps its current package.");
        }
    }

    public static async Task<PublishedModel> VisibleModelAsync(this IDevicesStore store, Guid modelId, Guid userId, CancellationToken ct) =>
        await store.FindModelAsync(modelId, ct) is { } model && model.IsVisibleTo(userId)
            ? model
            : throw new NotFoundException("Model not found or not published.");

    public static async Task<Configuration> OwnConfigurationAsync(this IDevicesStore store, Guid id, Guid userId, CancellationToken ct) =>
        await store.FindConfigurationAsync(id, ct) is { } configuration && configuration.OwnerId == userId
            ? configuration
            : throw new NotFoundException("Configuration not found.");
}
