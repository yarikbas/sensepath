using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

/// <summary>Port to training's own database (EF Core adapter in Infrastructure).</summary>
public interface ITrainingStore
{
    Task<TrainableDataset?> FindDatasetAsync(Guid datasetId, CancellationToken cancellationToken);

    /// <summary>The owner's reviewed datasets, newest first.</summary>
    Task<IReadOnlyList<TrainableDataset>> DatasetsOfAsync(Guid ownerId, CancellationToken cancellationToken);

    Task<TrainingJob?> FindJobAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Jobs of one owner, or of everyone when <paramref name="ownerId"/> is <c>null</c>; newest first.</summary>
    Task<IReadOnlyList<TrainingJob>> JobsAsync(Guid? ownerId, CancellationToken cancellationToken);

    Task<bool> HasActiveJobAsync(Guid datasetId, CancellationToken cancellationToken);

    Task<ModelVersion?> FindModelAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Models of one owner, or of everyone when <paramref name="ownerId"/> is <c>null</c>; newest first.</summary>
    Task<IReadOnlyList<ModelVersion>> ModelsAsync(Guid? ownerId, CancellationToken cancellationToken);

    /// <summary>1 for the first model of a dataset, then counting up.</summary>
    Task<int> NextVersionAsync(Guid datasetId, CancellationToken cancellationToken);

    void Add(TrainableDataset dataset);

    void Add(TrainingJob job);

    void Add(ModelVersion model);

    Task SaveChangesAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}

/// <summary>
/// Port to where models are trained. The local-worker adapter hands jobs to ml-worker over Kafka
/// (through the outbox, so a job is sent if and only if it was saved); later adapters can start a
/// cloud GPU instead.
/// </summary>
public interface IComputeProvider
{
    void Submit(TrainingJob job, TrainableDataset dataset);

    void Cancel(TrainingJob job);
}

/// <summary>Events training announces (outbox adapter in Infrastructure).</summary>
public interface ITrainingEvents
{
    void ModelPublished(ModelVersion model);

    void ModelUnpublished(ModelVersion model, DateTimeOffset at);
}

/// <summary>Asks billing whether the user's trial or subscription is running; new trainings need it.</summary>
public interface IEntitlements
{
    Task<bool> IsActiveAsync(Guid userId, CancellationToken cancellationToken);
}
