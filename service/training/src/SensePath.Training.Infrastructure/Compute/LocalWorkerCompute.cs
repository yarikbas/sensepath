using Google.Protobuf.WellKnownTypes;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Infrastructure.Compute;

/// <summary>
/// Hands jobs to ml-worker processes over Kafka (topic <c>training.job-requests</c>). A worker on
/// the GTX 1050 PC, in the cluster or on a rented GPU takes them; this adapter does not care where.
/// Written through the outbox, so a request leaves only if the job was saved.
/// </summary>
internal sealed class LocalWorkerCompute(IEventOutbox outbox) : IComputeProvider
{
    public const string Topic = "training.job-requests";

    public void Submit(TrainingJob job, TrainableDataset dataset)
    {
        ArgumentNullException.ThrowIfNull(job);
        ArgumentNullException.ThrowIfNull(dataset);
        var request = new TrainingRequested
        {
            JobId = job.Id.ToString(),
            DatasetId = job.DatasetId.ToString(),
            OwnerId = job.OwnerId.ToString(),
            Bucket = dataset.Bucket,
            ManifestKey = dataset.ManifestKey,
            Epochs = job.Epochs,
            RequestedAt = Timestamp.FromDateTimeOffset(job.CreatedAt),
            ArtifactPrefix = job.ArtifactPrefix,
        };
        request.Labels.AddRange(job.Labels);
        outbox.Add(Topic, job.Id.ToString(), request);
    }

    public void Cancel(TrainingJob job)
    {
        ArgumentNullException.ThrowIfNull(job);
        outbox.Add(Topic, job.Id.ToString(), new TrainingCancelled
        {
            JobId = job.Id.ToString(),
            CancelledAt = Timestamp.FromDateTimeOffset(job.FinishedAt ?? DateTimeOffset.UtcNow),
        });
    }
}
