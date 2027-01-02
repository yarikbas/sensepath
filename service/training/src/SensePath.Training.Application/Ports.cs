using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

/// <summary>Port to training's own database (EF Core adapter in Infrastructure).</summary>
public interface ITrainingStore
{
    /// <summary>Remembers in the admin journal what an admin did.</summary>
    void Record(Guid adminId, string kind, string subject, string? details);

    Task<TrainableDataset?> FindDatasetAsync(Guid datasetId, CancellationToken cancellationToken);

    /// <summary>The owner's reviewed datasets, newest first.</summary>
    Task<IReadOnlyList<TrainableDataset>> DatasetsOfAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>What the user may pick to train: their own datasets and, for an admin, the ready-made one; newest first.</summary>
    Task<IReadOnlyList<TrainableDataset>> TrainableByAsync(Guid userId, bool isAdmin, CancellationToken cancellationToken);

    Task<TrainableDataset?> FindStarterAsync(CancellationToken cancellationToken);

    Task<TrainingJob?> FindJobAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Jobs of one owner, or of everyone when <paramref name="ownerId"/> is <c>null</c>; newest first.</summary>
    Task<IReadOnlyList<TrainingJob>> JobsAsync(Guid? ownerId, CancellationToken cancellationToken);

    Task<bool> HasActiveJobAsync(Guid datasetId, CancellationToken cancellationToken);

    /// <summary>Everything trained or being trained on the dataset.</summary>
    Task<IReadOnlyList<TrainingJob>> JobsOfDatasetAsync(Guid datasetId, CancellationToken cancellationToken);

    Task<IReadOnlyList<ModelVersion>> ModelsOfDatasetAsync(Guid datasetId, CancellationToken cancellationToken);

    Task<ModelVersion?> FindModelAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>The models of a person, newest first; for an admin also those other people have or had (<see cref="ModelVersion.ConcernsAdmin"/>).</summary>
    Task<IReadOnlyList<ModelVersion>> ModelsAsync(Guid userId, bool admin, CancellationToken cancellationToken);

    /// <summary>1 for the first model of a dataset, then counting up.</summary>
    Task<int> NextVersionAsync(Guid datasetId, CancellationToken cancellationToken);

    Task<TrainingPreference?> FindPreferenceAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Computers connected by the user, newest first; disconnected ones are left out.</summary>
    Task<IReadOnlyList<TrainingComputer>> ComputersOfAsync(Guid ownerId, CancellationToken cancellationToken);

    Task<TrainingComputer?> FindComputerAsync(Guid id, CancellationToken cancellationToken);

    Task<TrainingComputer?> FindComputerByKeyAsync(string keyHash, CancellationToken cancellationToken);

    /// <summary>Whether an admin has blocked the owner; then their computers are refused.</summary>
    Task<bool> IsOwnerBlockedAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>
    /// Records the block as of <paramref name="at"/>, so the owner's computers are refused until unblocked.
    /// Idempotent, and safe against out-of-order delivery: an event older than the last transition is ignored.
    /// Returns whether the owner is blocked after applying, which is false when a newer unblock already won.
    /// </summary>
    Task<bool> ApplyBlockAsync(Guid ownerId, DateTimeOffset at, CancellationToken cancellationToken);

    /// <summary>
    /// Records the unblock as of <paramref name="at"/>, so the owner's computers work again. Idempotent, and
    /// safe against out-of-order delivery: an event older than the last transition is ignored.
    /// </summary>
    Task ApplyUnblockAsync(Guid ownerId, DateTimeOffset at, CancellationToken cancellationToken);

    /// <summary>
    /// Drops the owner's block row on account deletion so nothing of them is left behind.
    /// </summary>
    Task MarkOwnerDeletedAsync(Guid ownerId, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>An event about a person may come after they have deleted the account; it must not bring anything back.</summary>
    Task<bool> IsDeletedAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Is a shared server computer connected (it may be switched off now)?</summary>
    Task<bool> HasServerComputerAsync(CancellationToken cancellationToken);

    Task<bool> HasOwnComputerAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>
    /// Gives the computer its next job and saves that: the one it was already running, else the oldest one waiting
    /// for it. Two computers never get the same job and one computer never gets two.
    /// </summary>
    Task<TrainingJob?> TakeNextJobAsync(TrainingComputer computer, DateTimeOffset now, CancellationToken cancellationToken);

    Task<IReadOnlyList<TrainingJob>> RunningJobsOnAsync(Guid computerId, CancellationToken cancellationToken);

    /// <summary>Queued remote jobs waiting for a server computer (not for an owner's own computer).</summary>
    Task<IReadOnlyList<TrainingJob>> JobsWaitingForServerAsync(CancellationToken cancellationToken);

    /// <summary>The same for jobs that wait for a computer of their owner.</summary>
    Task<IReadOnlyList<TrainingJob>> JobsWaitingForOwnComputerAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>
    /// Running jobs whose worker or connected computer gave no sign since <paramref name="quietSince"/>, and jobs
    /// that wait for a worker since before <paramref name="waitingSince"/>.
    /// </summary>
    Task<IReadOnlyList<TrainingJob>> QuietJobsAsync(DateTimeOffset quietSince, DateTimeOffset waitingSince, CancellationToken cancellationToken);

    void Add(TrainingPreference preference);

    void Add(TrainingComputer computer);

    void Add(TrainableDataset dataset);

    void Add(TrainingJob job);

    void Add(ModelVersion model);

    void Remove(TrainableDataset dataset);

    void Remove(TrainingJob job);

    void Remove(ModelVersion model);

    /// <summary>Deletes the user's connected and disconnected computers and the chosen place.</summary>
    Task DeleteComputersAndPreferenceAsync(Guid userId, CancellationToken cancellationToken);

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
    /// <summary>Does anybody take these jobs? If not, they wait for a connected server computer.</summary>
    bool HasWorkers { get; }

    void Submit(TrainingJob job, TrainableDataset dataset);

    void Cancel(TrainingJob job);
}

/// <summary>
/// Dataset photos and model files for connected computers (S3 adapter in Infrastructure). The files pass through
/// this service, so a computer never gets a storage key and sees only the files of its own job.
/// </summary>
public interface ITrainingFiles
{
    /// <summary>The object, or <c>null</c> when it does not exist.</summary>
    Task<Stream?> OpenImageAsync(string bucket, string key, CancellationToken cancellationToken);

    Task SaveModelAsync(string key, Stream content, CancellationToken cancellationToken);

    Task<bool> ModelExistsAsync(string key, CancellationToken cancellationToken);

    /// <summary>Deletes every model file whose key starts with <paramref name="prefix"/>; none is fine too.</summary>
    /// <exception cref="HttpRequestException">Storage does not answer; try again later.</exception>
    Task DeleteModelsAsync(string prefix, CancellationToken cancellationToken);
}

/// <summary>A model trained on the ready-made dataset before the release.</summary>
/// <param name="Id">Follows from the file, so a new release with another model adds a new version.</param>
/// <param name="Labels">In label order; the model fits only a dataset with exactly these classes.</param>
public sealed record StarterModel(Guid Id, IReadOnlyList<string> Labels, int Epochs, ModelMetrics Metrics, ModelEvaluation? Evaluation = null);

/// <summary>Port to the model that comes with a release (files next to the service).</summary>
public interface IStarterModelFile
{
    /// <summary><c>null</c> when this installation has none.</summary>
    StarterModel? Model { get; }

    Stream OpenOnnx();

    /// <summary>The same model compiled for the OAK camera; <c>null</c> when the release has none.</summary>
    Stream? OpenBlob();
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
