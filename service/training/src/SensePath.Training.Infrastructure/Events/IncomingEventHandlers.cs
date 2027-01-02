using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Application;

namespace SensePath.Training.Infrastructure.Events;

/// <summary>catalog's <c>DatasetReady</c> (topic <c>catalog.dataset-events</c>): a dataset can be trained.</summary>
internal sealed class DatasetReadyHandler(WorkerReports reports) : IHandleEvent<DatasetReady>
{
    public const string Topic = "catalog.dataset-events";

    public Task HandleAsync(DatasetReady message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (!Guid.TryParse(message.DatasetId, out var datasetId) || !Guid.TryParse(message.OwnerId, out var ownerId))
        {
            return Task.CompletedTask;
        }

        var labels = message.Classes.Select(c => c.Key).ToList();
        return reports.DatasetReadyAsync(datasetId, ownerId, message.Name, labels, message.ImageCount, message.AnnotationCount, message.Bucket, message.ManifestKey, message.ApprovedAt.ToDateTimeOffset(), message.Starter, cancellationToken);
    }
}

/// <summary>A dataset or a person is gone: catalog's <c>DatasetDeleted</c> and identity's <c>UserDeleted</c> (topic <c>identity.user-events</c>).</summary>
internal sealed class DeletionHandler(Deletion deletion) : IHandleEvent<DatasetDeleted>, IHandleEvent<UserDeleted>
{
    public Task HandleAsync(DatasetDeleted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.DatasetId, out var id) ? deletion.DatasetAsync(id, cancellationToken) : Task.CompletedTask;
    }

    public Task HandleAsync(UserDeleted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id) ? deletion.UserAsync(id, cancellationToken) : Task.CompletedTask;
    }
}

/// <summary>An account was blocked or unblocked (identity's <c>UserBlocked</c>/<c>UserUnblocked</c>, topic <c>identity.user-events</c>): refuse or restore the owner's computers.</summary>
internal sealed class BlockHandler(Blocking blocking) : IHandleEvent<UserBlocked>, IHandleEvent<UserUnblocked>
{
    public Task HandleAsync(UserBlocked message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id)
            ? blocking.BlockAsync(id, message.BlockedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(UserUnblocked message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.UserId, out var id)
            ? blocking.UnblockAsync(id, message.UnblockedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }
}

/// <summary>ml-worker's reports (topic <c>training.worker-events</c>).</summary>
internal sealed class WorkerEventsHandler(WorkerReports reports)
    : IHandleEvent<TrainingStarted>, IHandleEvent<TrainingProgress>, IHandleEvent<TrainingSucceeded>, IHandleEvent<TrainingFailed>
{
    public const string Topic = "training.worker-events";

    public Task HandleAsync(TrainingStarted message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.JobId, out var id)
            ? reports.StartedAsync(id, message.Worker, message.StartedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(TrainingProgress message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.JobId, out var id)
            ? reports.ProgressAsync(id, message.Epoch, message.Loss, message.Map50, message.ReportedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }

    public Task HandleAsync(TrainingSucceeded message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (!Guid.TryParse(message.JobId, out var id))
        {
            return Task.CompletedTask;
        }

        if (message.Metrics is null)
        {
            return reports.FailedAsync(id, Domain.FailureCodes.InvalidResult, message.FinishedAt.ToDateTimeOffset(), cancellationToken);
        }

        var metrics = new Domain.ModelMetrics(message.Metrics.Map50, message.Metrics.Map5095, message.Metrics.Precision, message.Metrics.Recall);
        return reports.SucceededAsync(id, metrics, EvaluationMessage.Read(message.Evaluation), message.OnnxKey, message.BlobKey, message.FinishedAt.ToDateTimeOffset(), cancellationToken);
    }

    public Task HandleAsync(TrainingFailed message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.JobId, out var id)
            ? reports.FailedAsync(id, message.Reason, message.FailedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }
}
