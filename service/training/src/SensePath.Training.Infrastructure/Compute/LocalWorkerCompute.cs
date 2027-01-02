using Google.Protobuf.WellKnownTypes;
using Microsoft.Extensions.Options;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Infrastructure.Compute;

public sealed class ComputeOptions
{
    public const string SectionName = "Compute";

    /// <summary>Does an ml-worker run in the cluster? On Azure it does not: only its fake trainer could run there.</summary>
    public bool ClusterWorkers { get; set; } = true;
}

/// <summary>
/// Hands jobs to ml-worker processes in the cluster over Kafka (topic <c>training.job-requests</c>).
/// Computers outside the cluster do not see Kafka: they ask this service for jobs over HTTPS. Written through the outbox, so a request leaves only if the job was saved.
/// </summary>
internal sealed class LocalWorkerCompute(IEventOutbox outbox, IOptions<ComputeOptions> options) : IComputeProvider
{
    public const string Topic = "training.job-requests";

    public bool HasWorkers => options.Value.ClusterWorkers;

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
            ManifestKey = job.ManifestKeyIn(dataset),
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
