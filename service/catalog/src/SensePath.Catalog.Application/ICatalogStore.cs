using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

public enum DatasetSort
{
    UpdatedDesc,
    UpdatedAsc,
    NameAsc,
    NameDesc,
    CreatedDesc,
    CreatedAsc,
}

/// <param name="People">How many want it.</param>
public sealed record WantedClass(string Name, int People, DateTimeOffset Since);

public sealed record DatasetQuery(string? Search, DatasetStatus? Status, DatasetSort Sort, int Page, int PageSize, DatasetKind? Kind = null)
{
    public const int MaxPageSize = 100;
}

public sealed record Page<T>(IReadOnlyList<T> Items, int Total);

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

/// <summary>Port to the catalog's own database (EF Core adapter in Infrastructure).</summary>
public interface ICatalogStore
{
    /// <summary>
    /// Library classes the catalogue has photos of, plus the user's own classes and the library classes
    /// their datasets already use, ordered by name.
    /// </summary>
    Task<IReadOnlyList<ObjectClass>> VisibleClassesAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>
    /// Is <paramref name="key"/> already used by a class the user can pick? Model labels must be unique among those.
    /// </summary>
    Task<bool> ClassKeyTakenAsync(string key, Guid ownerId, CancellationToken cancellationToken);

    Task<ObjectClass?> FindClassAsync(Guid id, CancellationToken cancellationToken);

    Task<IReadOnlyList<ObjectClass>> FindClassesAsync(IReadOnlyCollection<Guid> ids, CancellationToken cancellationToken);

    /// <summary>Every library class, also those that have left the ready-made dataset.</summary>
    Task<IReadOnlyList<ObjectClass>> LibraryClassesAsync(CancellationToken cancellationToken);

    Task<bool> ClassInUseAsync(Guid classId, CancellationToken cancellationToken);

    Task<Dataset?> FindDatasetAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Every dataset and personal item of the user.</summary>
    Task<IReadOnlyList<Dataset>> DatasetsOfAsync(Guid ownerId, CancellationToken cancellationToken);

    /// <summary>What people want and the catalogue does not have yet.</summary>
    Task<IReadOnlyList<WantedClass>> WantedClassesAsync(CancellationToken cancellationToken);

    /// <summary>The same thing by thing: everything wanted whose photos are not collected.</summary>
    Task<IReadOnlyList<Dataset>> WantedDatasetsAsync(CancellationToken cancellationToken);

    Task<Page<Dataset>> ListDatasetsAsync(Guid ownerId, IReadOnlyCollection<DatasetKind> kinds, DatasetQuery query, CancellationToken cancellationToken);

    Task<DatasetImage?> FindImageAsync(Guid datasetId, Guid imageId, CancellationToken cancellationToken);

    Task<DatasetImage?> FindImageAsync(Guid imageId, CancellationToken cancellationToken);

    /// <summary>
    /// Gives the annotator a photo that waits, and to nobody else until <paramref name="until"/>: first the one they
    /// already hold, otherwise a random one. Saved at once.
    /// </summary>
    /// <param name="insteadOf">Comes only when no other photo waits.</param>
    Task<Guid?> TakeWaitingPhotoAsync(Guid annotatorId, Guid? insteadOf, DateTimeOffset now, DateTimeOffset until, CancellationToken cancellationToken);

    /// <summary>
    /// Until <see cref="CommitAsync"/> nobody else decides about photos of the same dataset. What is read afterwards is up to date.
    /// </summary>
    Task LockDatasetOfAsync(Guid imageId, CancellationToken cancellationToken);

    /// <summary>Ends what <see cref="LockDatasetOfAsync"/> began.</summary>
    Task CommitAsync(CancellationToken cancellationToken);

    Task<CheckSummary> CheckSummaryAsync(Guid annotatorId, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>What an annotator decided, newest first, with the names of the classes on each photo (of the owner's class when it was refused).</summary>
    Task<Page<(DatasetImage Image, DatasetStatus Status, IReadOnlyList<string> Classes)>> DecisionsOfAsync(Guid annotatorId, int page, int pageSize, CancellationToken cancellationToken);

    /// <summary>Photos people published in the catalogue, with their boxes.</summary>
    Task<(IReadOnlyList<DatasetImage> Images, IReadOnlyList<Annotation> Boxes)> PublishedAsync(CancellationToken cancellationToken);

    /// <summary>Removes the photos of other datasets that point at the files of these ones.</summary>
    Task RemoveCopiesAsync(IReadOnlyCollection<DatasetImage> originals, CancellationToken cancellationToken);

    /// <summary>The ready-made dataset and the packs (<see cref="StarterLibrary"/>).</summary>
    Task<IReadOnlyList<Dataset>> ReadyMadeDatasetsAsync(CancellationToken cancellationToken);

    /// <summary>Cleaned photos of these datasets with their boxes, oldest first; only to look at.</summary>
    Task<(IReadOnlyList<DatasetImage> Images, IReadOnlyList<Annotation> Boxes)> CleanedAsync(IReadOnlyCollection<Guid> datasetIds, CancellationToken cancellationToken);

    /// <summary>All photos of a dataset (any status), oldest first.</summary>
    Task<IReadOnlyList<DatasetImage>> ImagesOfAsync(Guid datasetId, CancellationToken cancellationToken);

    /// <summary>For each dataset with cleaned photos of its owner: how many there are and how many are decided.</summary>
    Task<IReadOnlyDictionary<Guid, CheckProgress>> CheckProgressAsync(IReadOnlyCollection<Guid> datasetIds, CancellationToken cancellationToken);

    /// <summary>For each dataset with a cleaned photo that was not refused: the small copy of the oldest one.</summary>
    Task<IReadOnlyDictionary<Guid, string>> CoverKeysAsync(IReadOnlyCollection<Guid> datasetIds, CancellationToken cancellationToken);

    /// <summary>Photos of any dataset with one of these files and no <see cref="DatasetImage.Credit"/>.</summary>
    Task<IReadOnlyList<DatasetImage>> UncreditedImagesAsync(IReadOnlyCollection<string> objectKeys, CancellationToken cancellationToken);

    /// <summary>
    /// Hashes of the photos in every approved training dataset except this one, whoever owns it, deleted ones included.
    /// Refused photos have earned nothing.
    /// </summary>
    Task<IReadOnlyList<ulong>> ApprovedPhotoHashesAsync(Guid exceptDatasetId, CancellationToken cancellationToken);

    /// <summary>Before an approved dataset goes: keeps the hashes of its photos (<see cref="RewardedPhoto"/>), at once.</summary>
    Task RememberRewardedAsync(Guid datasetId, CancellationToken cancellationToken);

    /// <summary>Training datasets of every owner with this status, oldest change first.</summary>
    Task<IReadOnlyList<Dataset>> TrainingDatasetsAsync(DatasetStatus status, CancellationToken cancellationToken);

    Task<IReadOnlyList<Annotation>> AnnotationsOfAsync(Guid datasetId, CancellationToken cancellationToken);

    /// <summary>Replaces all boxes of a dataset with <paramref name="annotations"/>.</summary>
    Task ReplaceAnnotationsAsync(Guid datasetId, IReadOnlyList<Annotation> annotations, CancellationToken cancellationToken);

    void AddRange(IEnumerable<Annotation> annotations);

    void Remove(IEnumerable<Annotation> annotations);

    /// <summary>Replaces the boxes of one photo.</summary>
    Task ReplaceAnnotationsOfAsync(DatasetImage image, IReadOnlyList<Annotation> annotations, CancellationToken cancellationToken);

    /// <summary>When this person agreed to the processing of their photos; <c>null</c> if they have not.</summary>
    Task<DateTimeOffset?> PhotoConsentAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Records the consent at once; one given earlier keeps its date.</summary>
    Task AddPhotoConsentAsync(PhotoConsent consent, CancellationToken cancellationToken);

    /// <summary>Deletes what is left of a person besides datasets: own classes, which no dataset may use any more, the consent and the rewarded photos.</summary>
    Task DeletePersonAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Photos of every owner that were started or uploaded before <paramref name="before"/> and are still not cleaned.</summary>
    Task<IReadOnlyList<DatasetImage>> UncleanedImagesAsync(DateTimeOffset before, CancellationToken cancellationToken);

    /// <summary>Leftovers to delete now, longest waiting first.</summary>
    Task<IReadOnlyList<Leftover>> DueLeftoversAsync(DateTimeOffset now, int limit, CancellationToken cancellationToken);

    /// <summary>Saves at once when to delete it again; <c>null</c> takes it off the list.</summary>
    Task SetNextTryAsync(Leftover leftover, DateTimeOffset? nextTryAt, CancellationToken cancellationToken);

    void AddRange(IEnumerable<Leftover> leftovers);

    void Add(DatasetImage image);

    void AddRange(IEnumerable<DatasetImage> images);

    void Remove(DatasetImage image);

    void Add(ObjectClass objectClass);

    void Remove(ObjectClass objectClass);

    void Add(Dataset dataset);

    void Remove(Dataset dataset);

    Task SaveChangesAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}
