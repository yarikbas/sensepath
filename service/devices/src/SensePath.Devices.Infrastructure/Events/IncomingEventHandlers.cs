using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Contracts.Packager.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;
using SensePath.Messaging;

namespace SensePath.Devices.Infrastructure.Events;

/// <summary>training's model registry (topic <c>training.model-events</c>): which models may go to devices.</summary>
internal sealed class ModelEventsHandler(PackageResults results) : IHandleEvent<ModelPublished>, IHandleEvent<ModelUnpublished>
{
    public const string Topic = "training.model-events";

    public Task HandleAsync(ModelPublished message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (!Guid.TryParse(message.ModelId, out var modelId) || !Guid.TryParse(message.DatasetId, out var datasetId) || !Guid.TryParse(message.OwnerId, out var ownerId))
        {
            return Task.CompletedTask;
        }

        var model = PublishedModel.From(
            modelId, datasetId, ownerId, message.Version, [.. message.Labels], message.OnnxKey, message.BlobKey, message.Metrics?.Map50 ?? 0, message.PublishedAt.ToDateTimeOffset(), message.Shared, message.Starter,
            message.Name, message.Purpose, message.Author, QualityOf(message.Evaluation));
        return results.ModelPublishedAsync(model, cancellationToken);
    }

    private static ModelQuality? QualityOf(ModelEvaluation? e) =>
        e is null ? null : new(e.Photos, [.. e.Classes.Select(c => new ItemQuality(c.Label, c.Objects, c.Found, c.Named))]);

    public Task HandleAsync(ModelUnpublished message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.ModelId, out var id) ? results.ModelUnpublishedAsync(id, cancellationToken) : Task.CompletedTask;
    }
}

/// <summary>packager's results (topic <c>packager.package-events</c>).</summary>
internal sealed class PackageEventsHandler(PackageResults results) : IHandleEvent<PackageBuilt>, IHandleEvent<PackageFailed>
{
    public const string Topic = "packager.package-events";

    public Task HandleAsync(PackageBuilt message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.PackageId, out var id)
            ? results.BuiltAsync(id, message.Bucket, message.Key, message.SizeBytes, message.Sha256, cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(PackageFailed message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.PackageId, out var id) ? results.FailedAsync(id, message.Reason, cancellationToken) : Task.CompletedTask;
    }
}

/// <summary>catalog's class names and personal items (topic <c>catalog.dataset-events</c>).</summary>
internal sealed class DatasetEventsHandler(PackageResults results)
    : IHandleEvent<DatasetReady>, IHandleEvent<PersonalItemReady>, IHandleEvent<PersonalItemRemoved>, IHandleEvent<WantedThingCollected>
{
    public const string Topic = "catalog.dataset-events";

    public Task HandleAsync(DatasetReady message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.DatasetId, out var datasetId) && Guid.TryParse(message.OwnerId, out var ownerId)
            ? results.ClassNamesAsync(datasetId, ownerId, message.Classes.DistinctBy(c => c.Key).ToDictionary(c => c.Key, c => c.Name), message.ApprovedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(PersonalItemReady message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (!Guid.TryParse(message.ItemId, out var itemId) || !Guid.TryParse(message.OwnerId, out var ownerId))
        {
            return Task.CompletedTask;
        }

        return results.PersonalItemReadyAsync(
            itemId, ownerId, message.Name, message.ClassKey, message.Bucket, [.. message.PhotoKeys], message.ReadyAt.ToDateTimeOffset(), cancellationToken);
    }

    public Task HandleAsync(PersonalItemRemoved message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.ItemId, out var itemId) && Guid.TryParse(message.OwnerId, out var ownerId)
            ? results.PersonalItemRemovedAsync(itemId, ownerId, message.RemovedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(WantedThingCollected message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.ItemId, out var itemId) && Guid.TryParse(message.OwnerId, out var ownerId)
            ? results.WantedThingCollectedAsync(itemId, ownerId, message.ClassKey, cancellationToken)
            : Task.CompletedTask;
    }
}

/// <summary>A dataset or a person is gone: catalog's <c>DatasetDeleted</c> and identity's <c>UserDeleted</c> (topic <c>identity.user-events</c>).</summary>
internal sealed class DeletionHandler(PackageResults results) : IHandleEvent<DatasetDeleted>, IHandleEvent<UserDeleted>
{
    public Task HandleAsync(DatasetDeleted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.DatasetId, out var id) && Guid.TryParse(message.OwnerId, out var ownerId)
            ? results.DatasetDeletedAsync(id, ownerId, cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(UserDeleted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id) ? results.UserDeletedAsync(id, cancellationToken) : Task.CompletedTask;
    }
}

/// <summary>An account was blocked or unblocked (identity's <c>UserBlocked</c>/<c>UserUnblocked</c>, topic <c>identity.user-events</c>): refuse or restore the owner's devices.</summary>
internal sealed class BlockHandler(IDevicesStore store) : IHandleEvent<UserBlocked>, IHandleEvent<UserUnblocked>
{
    public Task HandleAsync(UserBlocked message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id)
            ? store.ApplyBlockAsync(id, message.BlockedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(UserUnblocked message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id)
            ? store.ApplyUnblockAsync(id, message.UnblockedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }
}
