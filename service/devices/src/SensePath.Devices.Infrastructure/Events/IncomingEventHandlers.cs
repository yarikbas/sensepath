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
            modelId, datasetId, ownerId, message.Version, [.. message.Labels], message.OnnxKey, message.BlobKey, message.Metrics?.Map50 ?? 0, message.PublishedAt.ToDateTimeOffset());
        return results.ModelPublishedAsync(model, cancellationToken);
    }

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
