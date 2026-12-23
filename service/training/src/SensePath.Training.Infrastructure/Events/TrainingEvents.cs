using Google.Protobuf.WellKnownTypes;
using SensePath.Contracts.Training.V1;
using SensePath.Messaging;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Infrastructure.Events;

/// <summary>Model registry events (topic <c>training.model-events</c>), for the packager and devices.</summary>
internal sealed class TrainingEvents(IEventOutbox outbox) : ITrainingEvents
{
    public const string ModelTopic = "training.model-events";

    public void ModelPublished(ModelVersion model)
    {
        ArgumentNullException.ThrowIfNull(model);
        var published = new ModelPublished
        {
            ModelId = model.Id.ToString(),
            DatasetId = model.DatasetId.ToString(),
            OwnerId = model.OwnerId.ToString(),
            Version = model.Version,
            OnnxKey = model.OnnxKey,
            BlobKey = model.BlobKey ?? string.Empty,
            Metrics = new Contracts.Training.V1.ModelMetrics
            {
                Map50 = model.Metrics.Map50,
                Map5095 = model.Metrics.Map50To95,
                Precision = model.Metrics.Precision,
                Recall = model.Metrics.Recall,
            },
            PublishedAt = Timestamp.FromDateTimeOffset(model.PublishedAt ?? DateTimeOffset.UtcNow),
            Shared = model.IsShared,
            Starter = model.IsStarter,
            Name = model.Name,
            Purpose = model.Purpose.ToString(),
            // The signature is for the people the model is shared with; until then it stays here.
            Author = model.IsShared ? model.Author ?? string.Empty : string.Empty,
            Evaluation = EvaluationMessage.Write(model.Evaluation),
        };
        published.Labels.AddRange(model.Labels);
        outbox.Add(ModelTopic, model.Id.ToString(), published);
    }

    public void ModelUnpublished(ModelVersion model, DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(model);
        outbox.Add(ModelTopic, model.Id.ToString(), new ModelUnpublished { ModelId = model.Id.ToString(), UnpublishedAt = Timestamp.FromDateTimeOffset(at) });
    }
}
