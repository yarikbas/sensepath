using SensePath.Billing.Application;
using SensePath.Contracts.Catalog.V1;
using SensePath.Messaging;

namespace SensePath.Billing.Infrastructure.Events;

/// <summary>catalog's approvals and checked photos (topic <c>catalog.dataset-events</c>) become contributor credits.</summary>
internal sealed class CatalogEventsHandler(BillingService billing) : IHandleEvent<DatasetReady>, IHandleEvent<PhotosChecked>
{
    public Task HandleAsync(DatasetReady message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (!Guid.TryParse(message.DatasetId, out var datasetId) || !Guid.TryParse(message.OwnerId, out var ownerId))
        {
            return Task.CompletedTask;
        }

        // Now each annotator is announced in PhotosChecked. Before, the approval of the dataset paid for everything.
        var checkedBy = message.ChecksAnnounced ? [] : Counts(message.CheckedBy);
        if (!message.ChecksAnnounced && checkedBy.Count == 0 && Guid.TryParse(message.ApprovedBy, out var reviewer))
        {
            checkedBy[reviewer] = message.AnnotationCount; // sent before photos were checked one by one
        }

        return billing.DatasetApprovedAsync(datasetId, ownerId, message.LabeledImageCount, checkedBy, message.ApprovedAt.ToDateTimeOffset(), cancellationToken);
    }

    public Task HandleAsync(PhotosChecked message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        return Guid.TryParse(message.DatasetId, out var datasetId)
            ? billing.PhotosCheckedAsync(datasetId, Counts(message.CheckedBy), message.CheckedAt.ToDateTimeOffset(), cancellationToken)
            : Task.CompletedTask;
    }

    private static Dictionary<Guid, int> Counts(IEnumerable<CheckedBoxes> checkedBy) =>
        checkedBy.Where(c => Guid.TryParse(c.AnnotatorId, out _)).ToDictionary(c => Guid.Parse(c.AnnotatorId), c => c.BoxCount);
}
