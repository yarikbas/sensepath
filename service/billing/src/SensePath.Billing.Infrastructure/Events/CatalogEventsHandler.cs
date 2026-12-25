using SensePath.Billing.Application;
using SensePath.Contracts.Catalog.V1;
using SensePath.Messaging;

namespace SensePath.Billing.Infrastructure.Events;

/// <summary>catalog's approvals (topic <c>catalog.dataset-events</c>): verified labels become contributor credits.</summary>
internal sealed class CatalogEventsHandler(BillingService billing) : IHandleEvent<DatasetReady>
{
    public Task HandleAsync(DatasetReady message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (!Guid.TryParse(message.DatasetId, out var datasetId) || !Guid.TryParse(message.OwnerId, out var ownerId))
        {
            return Task.CompletedTask;
        }

        var checkedBy = message.CheckedBy.Where(c => Guid.TryParse(c.AnnotatorId, out _)).ToDictionary(c => Guid.Parse(c.AnnotatorId), c => c.BoxCount);
        if (checkedBy.Count == 0 && Guid.TryParse(message.ApprovedBy, out var reviewer))
        {
            checkedBy[reviewer] = message.AnnotationCount; // sent before photos were checked one by one
        }

        return billing.DatasetApprovedAsync(datasetId, ownerId, message.LabeledImageCount, checkedBy, message.ApprovedAt.ToDateTimeOffset(), cancellationToken);
    }
}
