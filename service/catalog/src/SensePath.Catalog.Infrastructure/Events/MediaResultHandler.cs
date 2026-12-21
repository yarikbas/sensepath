using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.Contracts.Media.V1;
using SensePath.Messaging;

namespace SensePath.Catalog.Infrastructure.Events;

/// <summary>Turns media's events (topic <c>media.image-events</c>) into calls on <see cref="ImageService"/>.</summary>
internal sealed class MediaResultHandler(ImageService images) : IHandleEvent<ImageProcessed>, IHandleEvent<ImageRejected>
{
    public const string Topic = "media.image-events";

    public Task HandleAsync(ImageProcessed message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (!Ids(message.DatasetId, message.ImageId, out var datasetId, out var imageId))
        {
            return Task.CompletedTask;
        }

        var result = new ProcessedPhoto(
            message.ObjectKey,
            message.ContentType,
            message.SizeBytes,
            message.Width,
            message.Height,
            message.ThumbnailKey,
            message.PerceptualHash,
            message.FacesBlurred);
        return images.ApplyProcessedAsync(datasetId, imageId, result, cancellationToken);
    }

    public Task HandleAsync(ImageRejected message, EventContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (!Ids(message.DatasetId, message.ImageId, out var datasetId, out var imageId))
        {
            return Task.CompletedTask;
        }

        var reason = message.Reason switch
        {
            RejectionReason.TooSmall => PhotoRejection.TooSmall,
            RejectionReason.TooLarge => PhotoRejection.TooLarge,
            _ => PhotoRejection.Unreadable,
        };
        return images.ApplyRejectedAsync(datasetId, imageId, reason, cancellationToken);
    }

    /// <summary>Ids come from our own events; anything else is not ours and is skipped.</summary>
    private static bool Ids(string dataset, string image, out Guid datasetId, out Guid imageId)
    {
        imageId = Guid.Empty;
        return Guid.TryParse(dataset, out datasetId) && Guid.TryParse(image, out imageId);
    }
}
