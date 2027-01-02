namespace SensePath.Training.Domain;

/// <summary>Loss and validation mAP@0.5 after one epoch, for the progress chart.</summary>
public sealed record EpochPoint(int Epoch, double Loss, double Map50);

/// <summary>
/// One request to train a detector on a dataset. A worker reports start, per-epoch progress and the
/// result; reports that arrive after the job ended (cancelled, repeated, out of order) are ignored,
/// so the worker's events can be delivered more than once.
/// </summary>
public sealed class TrainingJob
{
    public const int MaxEpochs = 300;
    public const int MaxErrorLength = 1000;

    private readonly List<EpochPoint> _history = [];

    private TrainingJob()
    {
    }

    public Guid Id { get; private set; }

    public Guid DatasetId { get; private set; }

    public Guid OwnerId { get; private set; }

    public string DatasetName { get; private set; } = string.Empty;

    /// <summary>Name and purpose of the model to come; the owner can change them on the model.</summary>
    public string ModelName { get; private set; } = string.Empty;

    public ModelPurpose Purpose { get; private set; }

    public IReadOnlyList<string> Labels { get; private set; } = [];

    /// <summary>
    /// The description of the version of the dataset the job was asked for; the owner may change the dataset meanwhile.
    /// <c>null</c> for jobs of a release that did not keep it.
    /// </summary>
    public string? ManifestKey { get; private set; }

    public JobStatus Status { get; private set; }

    public int Epochs { get; private set; }

    public int Epoch { get; private set; }

    public string? Worker { get; private set; }

    public TrainingPlace Place { get; private set; }

    /// <summary>A connected computer comes and takes this job; otherwise it was sent to the workers' queue.</summary>
    public bool WaitsForComputer { get; private set; }

    /// <summary>The connected computer that took the job.</summary>
    public Guid? ComputerId { get; private set; }

    public string? Error { get; private set; }

    public ModelMetrics? Metrics { get; private set; }

    public Guid? ModelId { get; private set; }

    /// <summary>Trained on the ready-made dataset, see <see cref="TrainableDataset.IsStarter"/>.</summary>
    public bool IsStarter { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset? StartedAt { get; private set; }

    /// <summary>The start or the latest finished epoch, also a repeated one: it shows that the job gets on.</summary>
    public DateTimeOffset? LastSignAt { get; private set; }

    public DateTimeOffset? FinishedAt { get; private set; }

    public IReadOnlyList<EpochPoint> History => _history;

    public bool IsActive => Status is JobStatus.Queued or JobStatus.Running;

    /// <summary>Where the worker uploads model files.</summary>
    public string ArtifactPrefix => ArtifactPrefixOf(Id);

    public double ProgressFraction => Status == JobStatus.Succeeded ? 1 : Epochs == 0 ? 0 : (double)Epoch / Epochs;

    public static string ArtifactPrefixOf(Guid jobId) => $"jobs/{jobId}/";

    public static TrainingJob Queue(TrainableDataset dataset, int epochs, DateTimeOffset now, TrainingPlace place = TrainingPlace.RemoteServer, bool waitsForComputer = false, string? modelName = null, ModelPurpose purpose = ModelPurpose.General)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        if (epochs is < 1 or > MaxEpochs)
        {
            throw new DomainException("InvalidEpochs", $"Epochs must be 1-{MaxEpochs}.");
        }

        return new TrainingJob
        {
            Id = Guid.CreateVersion7(now),
            DatasetId = dataset.DatasetId,
            OwnerId = dataset.OwnerId,
            DatasetName = dataset.Name,
            ModelName = string.IsNullOrWhiteSpace(modelName) ? DefaultName(dataset.Name) : ModelCard.Name(modelName),
            Purpose = purpose,
            Labels = [.. dataset.Labels],
            ManifestKey = dataset.ManifestKey,
            Epochs = epochs,
            Place = place,
            WaitsForComputer = waitsForComputer,
            Status = JobStatus.Queued,
            IsStarter = dataset.IsStarter,
            CreatedAt = now,
        };
    }

    /// <summary>A training done before the release, whose model comes with the service. The id is fixed, so it is added only once.</summary>
    public static TrainingJob Shipped(Guid id, TrainableDataset starter, int epochs, DateTimeOffset now)
    {
        var job = Queue(starter, epochs, now);
        job.Id = id;
        return job;
    }

    public string ManifestKeyIn(TrainableDataset dataset)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        return ManifestKey ?? dataset.ManifestKey;
    }

    public bool Start(string worker, DateTimeOffset now)
    {
        if (Status != JobStatus.Queued)
        {
            return false;
        }

        Sign(now);

        Status = JobStatus.Running;
        Worker = worker;
        StartedAt = now;
        return true;
    }

    /// <summary>
    /// Stop waiting for a server computer and run on the cluster instead: used when the last server computer
    /// is blocked while this job is still queued. The caller submits it to the compute provider.
    /// </summary>
    public void SendToCluster()
    {
        if (Status == JobStatus.Queued && WaitsForComputer)
        {
            WaitsForComputer = false;
        }
    }

    /// <summary>A computer that crashed takes its own running job again and starts it over.</summary>
    public void TakenBy(TrainingComputer computer, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(computer);
        ComputerId = computer.Id;
        Start(computer.Name, now);
    }

    /// <summary>How many epochs there are was decided when the training was asked for; a worker does not change it.</summary>
    public bool Progress(int epoch, double loss, double map50, DateTimeOffset now)
    {
        // A worker may skip the "started" news (e.g. it was lost); progress implies it started.
        if (Status == JobStatus.Queued)
        {
            Start(Worker ?? "unknown", now);
        }

        var isNews = LastSignAt < now;
        Sign(now);
        if (Status == JobStatus.Running && epoch == 1 && Epoch > 1 && isNews)
        {
            // The worker crashed or ran out of memory and started over.
            _history.Clear();
            Epoch = 0;
        }

        if (Status != JobStatus.Running || epoch <= Epoch || epoch > Epochs)
        {
            return false;
        }

        Epoch = epoch;
        if (double.IsFinite(loss) && Shares.IsShare(map50))
        {
            _history.Add(new EpochPoint(epoch, loss, map50)); // the rest cannot be drawn
        }

        return true;
    }

    /// <returns>The new model version, or <c>null</c> when the job already ended.</returns>
    public ModelVersion? Succeed(ModelMetrics metrics, string onnxKey, string? blobKey, int version, DateTimeOffset now, string datasetName, ModelEvaluation? evaluation = null)
    {
        ArgumentNullException.ThrowIfNull(metrics);
        if (!IsActive)
        {
            return null;
        }

        Metrics = metrics.With(evaluation?.Validate(Labels)).Validate();
        Status = JobStatus.Succeeded;
        Epoch = Math.Max(Epoch, Epochs);
        FinishedAt = now;
        var model = ModelVersion.Create(this, version, Metrics, evaluation, onnxKey, blobKey, datasetName, now);
        ModelId = model.Id;
        return model;
    }

    public bool Fail(string reason, DateTimeOffset now)
    {
        if (!IsActive)
        {
            return false;
        }

        Status = JobStatus.Failed;
        Error = string.IsNullOrWhiteSpace(reason) ? "Unknown error" : Cut(reason.Trim(), MaxErrorLength);
        FinishedAt = now;
        return true;
    }

    public void Cancel(DateTimeOffset now)
    {
        if (!IsActive)
        {
            throw new DomainException("WrongStatus", "Only a queued or running job can be cancelled.");
        }

        Status = JobStatus.Cancelled;
        FinishedAt = now;
    }

    /// <summary>A dataset may be called longer than a model.</summary>
    private static string DefaultName(string datasetName) =>
        Cut(datasetName, ModelCard.MaxNameLength).TrimEnd();

    /// <summary>Never half an emoji: the database refuses such a text.</summary>
    private static string Cut(string text, int most) =>
        text.Length <= most ? text : text[..(char.IsHighSurrogate(text[most - 1]) ? most - 1 : most)];

    private void Sign(DateTimeOffset now)
    {
        if (LastSignAt is null || LastSignAt < now)
        {
            LastSignAt = now;
        }
    }
}
