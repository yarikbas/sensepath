using Google.Protobuf.WellKnownTypes;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Contracts.Catalog.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.Infrastructure.Events;

/// <summary>Writes catalog events to the outbox; they are published after the transaction commits.</summary>
internal sealed class CatalogEvents(IEventOutbox outbox) : ICatalogEvents
{
    public const string ImageTopic = "catalog.image-events";

    public void ImageUploaded(DatasetImage image)
    {
        ArgumentNullException.ThrowIfNull(image);
        // Keyed by dataset, so events of one dataset stay in order.
        outbox.Add(ImageTopic, image.DatasetId.ToString(), new ImageUploaded
        {
            ImageId = image.Id.ToString(),
            DatasetId = image.DatasetId.ToString(),
            OwnerId = image.OwnerId.ToString(),
            ObjectKey = image.ObjectKey,
            ContentType = image.ContentType,
            SizeBytes = image.SizeBytes ?? 0,
            UploadedAt = Timestamp.FromDateTimeOffset(image.UploadedAt ?? DateTimeOffset.UtcNow),
        });
    }
}
