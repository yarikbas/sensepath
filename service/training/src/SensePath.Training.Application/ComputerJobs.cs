using System.Diagnostics.CodeAnalysis;
using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>What the program on a connected computer does: takes a job, downloads its data, reports, uploads the model.</summary>
public sealed class ComputerJobs(ITrainingStore store, ITrainingFiles files, WorkerReports reports, ManifestPhotos photos, TimeProvider clock)
{
    public const string OnnxFile = "model.onnx";
    public const string BlobFile = "model.blob";

    private static readonly string[] ModelFiles = [OnnxFile, BlobFile, "labels.json"];

    /// <summary>Checks a computer's key. Unknown keys and disconnected computers get <c>null</c>.</summary>
    public async Task<TrainingComputer?> AuthenticateAsync(string key, CancellationToken ct)
    {
        var computer = string.IsNullOrEmpty(key) ? null : await store.FindComputerByKeyAsync(ComputersService.HashOf(key), ct);
        if (computer is not { IsActive: true })
        {
            return null;
        }

        // A refused computer does nothing, so it is not shown as working.
        if (!await store.IsOwnerBlockedAsync(computer.OwnerId, ct) && computer.Seen(clock.GetUtcNow()))
        {
            await store.SaveChangesAsync(ct);
        }

        return computer;
    }

    /// <summary>
    /// Whether the owner is blocked. The key is still valid, so this is told apart from an unknown key: the
    /// block is temporary and the connected computer should wait and retry rather than give up and ask to reconnect.
    /// </summary>
    public Task<bool> IsOwnerBlockedAsync(Guid ownerId, CancellationToken ct) => store.IsOwnerBlockedAsync(ownerId, ct);

    public Task<TrainingJob?> NextAsync(TrainingComputer computer, CancellationToken ct) =>
        store.TakeNextJobAsync(computer, clock.GetUtcNow(), ct);

    /// <summary>A job this computer took, whatever became of it since.</summary>
    public async Task<TrainingJob> JobAsync(TrainingComputer computer, Guid jobId, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(computer);
        var job = await store.FindJobAsync(jobId, ct);
        return job is not null && job.ComputerId == computer.Id ? job : throw new NotFoundException("Training not found.");
    }

    public async Task<Stream> ManifestAsync(TrainingComputer computer, Guid jobId, CancellationToken ct)
    {
        var (job, dataset) = await JobAndDatasetAsync(computer, jobId, ct);
        return await files.OpenImageAsync(dataset.Bucket, job.ManifestKeyIn(dataset), ct) ?? throw new NotFoundException("Manifest not found.");
    }

    /// <summary>
    /// Only photos the job may be trained on: catalog stores them as <c>datasets/{datasetId}/{name}</c>. Photos that
    /// others have published stay where they are, in the folders of their datasets, and the manifest names them.
    /// </summary>
    public async Task<Stream> PhotoAsync(TrainingComputer computer, Guid jobId, string? key, CancellationToken ct)
    {
        var (job, dataset) = await JobAndDatasetAsync(computer, jobId, ct);
        if (!IsPhoto(key) || (!key.StartsWith($"datasets/{dataset.DatasetId}/", StringComparison.Ordinal) && !await photos.ContainsAsync(dataset.Bucket, job.ManifestKeyIn(dataset), key, ct)))
        {
            throw new NotFoundException("Photo not found.");
        }

        return await files.OpenImageAsync(dataset.Bucket, key, ct) ?? throw new NotFoundException("Photo not found.");
    }

    public async Task UploadAsync(TrainingComputer computer, Guid jobId, string file, Stream content, CancellationToken ct)
    {
        var job = await ActiveJobAsync(computer, jobId, ct);
        if (!ModelFiles.Contains(file, StringComparer.Ordinal))
        {
            throw new NotFoundException("Unknown model file.");
        }

        // The server refuses bodies over 30 MB, so memory is enough.
        using var body = new MemoryStream();
        await content.CopyToAsync(body, ct);
        if (body.Length == 0 || (file == OnnxFile && !OnnxShape.IsModel(body.GetBuffer().AsSpan(0, (int)body.Length))))
        {
            throw new DomainException("InvalidModel", "The file is not a model.");
        }

        body.Position = 0;
        await files.SaveModelAsync(job.ArtifactPrefix + file, body, ct);
        if (await store.FindJobAsync(jobId, ct) is null)
        {
            // The dataset was deleted during the upload.
            await files.DeleteModelsAsync(job.ArtifactPrefix, ct);
            throw new NotFoundException("Training not found.");
        }
    }

    public async Task ProgressAsync(TrainingComputer computer, Guid jobId, int epoch, int epochs, double loss, double map50, CancellationToken ct)
    {
        await JobAsync(computer, jobId, ct);
        if (epoch is < 1 or > TrainingJob.MaxEpochs || epochs is < 1 or > TrainingJob.MaxEpochs)
        {
            throw new DomainException("InvalidEpochs", $"Epochs must be 1-{TrainingJob.MaxEpochs}.");
        }

        await reports.ProgressAsync(jobId, epoch, loss, map50, clock.GetUtcNow(), ct);
        await store.SaveChangesAsync(ct);
    }

    public async Task SucceededAsync(TrainingComputer computer, Guid jobId, ModelMetrics metrics, ModelEvaluation? evaluation, CancellationToken ct)
    {
        var job = await JobAsync(computer, jobId, ct);
        if (!await files.ModelExistsAsync(job.ArtifactPrefix + OnnxFile, ct))
        {
            throw new DomainException("ModelMissing", "Upload model.onnx before reporting success.");
        }

        var blobKey = await files.ModelExistsAsync(job.ArtifactPrefix + BlobFile, ct) ? job.ArtifactPrefix + BlobFile : null;
        await reports.SucceededAsync(jobId, metrics, evaluation, job.ArtifactPrefix + OnnxFile, blobKey, clock.GetUtcNow(), ct);
        await store.SaveChangesAsync(ct);
    }

    public async Task FailedAsync(TrainingComputer computer, Guid jobId, string? reason, CancellationToken ct)
    {
        await JobAsync(computer, jobId, ct);
        await reports.FailedAsync(jobId, reason ?? string.Empty, clock.GetUtcNow(), ct);
        await store.SaveChangesAsync(ct);
    }

    /// <summary><c>datasets/{datasetId}/{name}</c> and nothing that leads elsewhere.</summary>
    private static bool IsPhoto([NotNullWhen(true)] string? key) =>
        key?.Split('/') is ["datasets", var dataset, { Length: > 0 }]
        && Guid.TryParse(dataset, out _)
        && !key.Contains('\\', StringComparison.Ordinal)
        && !key.Contains("..", StringComparison.Ordinal);

    private async Task<TrainingJob> ActiveJobAsync(TrainingComputer computer, Guid jobId, CancellationToken ct) =>
        await JobAsync(computer, jobId, ct) is { IsActive: true } job ? job : throw new NotFoundException("Training not found.");

    private async Task<(TrainingJob Job, TrainableDataset Dataset)> JobAndDatasetAsync(TrainingComputer computer, Guid jobId, CancellationToken ct)
    {
        var job = await ActiveJobAsync(computer, jobId, ct);
        return (job, await store.FindDatasetAsync(job.DatasetId, ct) ?? throw new NotFoundException("Dataset not found."));
    }
}
