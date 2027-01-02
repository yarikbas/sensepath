using Google.Protobuf.WellKnownTypes;
using Microsoft.Extensions.Options;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Catalog.Infrastructure.Storage;
using SensePath.Contracts.Catalog.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.Infrastructure.Events;

/// <summary>Writes catalog events to the outbox; they are published after the transaction commits.</summary>
internal sealed class CatalogEvents(IEventOutbox outbox, IOptions<StorageOptions> storage) : ICatalogEvents
{
    public const string ImageTopic = "catalog.image-events";
    public const string DatasetTopic = "catalog.dataset-events";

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

    public void DatasetReady(
        Dataset dataset, IReadOnlyList<ObjectClass> classes, int imageCount, int labeledImageCount, int annotationCount, string manifestKey, IReadOnlyDictionary<Guid, int> checkedBy, DateTimeOffset approvedAt)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        ArgumentNullException.ThrowIfNull(classes);
        ArgumentNullException.ThrowIfNull(checkedBy);
        var ready = new DatasetReady
        {
            DatasetId = dataset.Id.ToString(),
            OwnerId = dataset.OwnerId.ToString(),
            Name = dataset.Name,
            ImageCount = imageCount,
            AnnotationCount = annotationCount,
            ApprovedAt = Timestamp.FromDateTimeOffset(approvedAt),
            ManifestKey = manifestKey,
            Bucket = storage.Value.Bucket,
            LabeledImageCount = labeledImageCount,
            Starter = dataset.IsStarter,
            ChecksAnnounced = true,
        };
        ready.Classes.AddRange(classes.Select(c => new Contracts.Catalog.V1.DatasetClass { ClassId = c.Id.ToString(), Key = c.Key, Name = c.Name }));
        ready.CheckedBy.AddRange(Boxes(checkedBy));
        outbox.Add(DatasetTopic, dataset.Id.ToString(), ready);
    }

    public void PhotosChecked(Dataset dataset, IReadOnlyDictionary<Guid, int> checkedBy, DateTimeOffset checkedAt)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        ArgumentNullException.ThrowIfNull(checkedBy);
        var done = new PhotosChecked { DatasetId = dataset.Id.ToString(), CheckedAt = Timestamp.FromDateTimeOffset(checkedAt) };
        done.CheckedBy.AddRange(Boxes(checkedBy));
        outbox.Add(DatasetTopic, dataset.Id.ToString(), done);
    }

    public void WantedThingCollected(Dataset wanted, ObjectClass thing, DateTimeOffset collectedAt)
    {
        ArgumentNullException.ThrowIfNull(wanted);
        ArgumentNullException.ThrowIfNull(thing);
        outbox.Add(DatasetTopic, wanted.Id.ToString(), new WantedThingCollected
        {
            ItemId = wanted.Id.ToString(),
            OwnerId = wanted.OwnerId.ToString(),
            ClassKey = thing.Key,
            CollectedAt = Timestamp.FromDateTimeOffset(collectedAt),
        });
    }

    public void PersonalItemReady(Dataset item, ObjectClass itemClass, IReadOnlyList<string> photoKeys, DateTimeOffset readyAt)
    {
        ArgumentNullException.ThrowIfNull(item);
        ArgumentNullException.ThrowIfNull(itemClass);
        ArgumentNullException.ThrowIfNull(photoKeys);
        var ready = new PersonalItemReady
        {
            ItemId = item.Id.ToString(),
            OwnerId = item.OwnerId.ToString(),
            Name = item.Name,
            ClassKey = itemClass.Key,
            Bucket = storage.Value.Bucket,
            ReadyAt = Timestamp.FromDateTimeOffset(readyAt),
        };
        ready.PhotoKeys.AddRange(photoKeys);
        outbox.Add(DatasetTopic, item.Id.ToString(), ready);
    }

    public void PersonalItemRemoved(Dataset item, DateTimeOffset removedAt)
    {
        ArgumentNullException.ThrowIfNull(item);
        outbox.Add(DatasetTopic, item.Id.ToString(), new PersonalItemRemoved
        {
            ItemId = item.Id.ToString(),
            OwnerId = item.OwnerId.ToString(),
            RemovedAt = Timestamp.FromDateTimeOffset(removedAt),
        });
    }

    public void DatasetDeleted(Dataset dataset, DateTimeOffset deletedAt)
    {
        ArgumentNullException.ThrowIfNull(dataset);
        outbox.Add(DatasetTopic, dataset.Id.ToString(), new DatasetDeleted
        {
            DatasetId = dataset.Id.ToString(),
            OwnerId = dataset.OwnerId.ToString(),
            DeletedAt = Timestamp.FromDateTimeOffset(deletedAt),
        });
    }

    private static IEnumerable<CheckedBoxes> Boxes(IReadOnlyDictionary<Guid, int> checkedBy) =>
        checkedBy.Select(c => new CheckedBoxes { AnnotatorId = c.Key.ToString(), BoxCount = c.Value });
}
