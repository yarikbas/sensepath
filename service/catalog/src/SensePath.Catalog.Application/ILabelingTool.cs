namespace SensePath.Catalog.Application;

/// <summary>A class offered in the labeling tool: <see cref="Key"/> is the label, <see cref="Name"/> what people read.</summary>
public sealed record LabelClass(string Key, string Name);

/// <summary>A box in fractions of the photo (0..1, from the top-left corner).</summary>
public sealed record LabelBox(string ClassKey, double X, double Y, double Width, double Height);

/// <summary>A photo to label: its id in catalog and the key of its cleaned copy in blob storage.</summary>
/// <param name="Boxes">Drawn elsewhere. A photo that has some counts as submitted; people can still correct it.</param>
public sealed record LabelingImage(Guid ImageId, string StorageKey, int Width, int Height, IReadOnlyList<LabelBox> Boxes);

/// <summary>Labels of one photo. <see cref="Done"/>: someone submitted it (possibly with no boxes: nothing to mark).</summary>
public sealed record LabeledImage(Guid ImageId, bool Done, IReadOnlyList<LabelBox> Boxes);

/// <summary>
/// Port to the labeling tool (Label Studio adapter in Infrastructure). People draw the boxes there;
/// catalog creates the project, sends the photos and later copies the finished labels back.
/// </summary>
public interface ILabelingTool
{
    /// <summary>Creates a project for drawing boxes of these classes; returns its id.</summary>
    Task<string> CreateProjectAsync(string title, IReadOnlyList<LabelClass> classes, CancellationToken cancellationToken);

    Task AddImagesAsync(string projectId, IReadOnlyList<LabelingImage> images, CancellationToken cancellationToken);

    /// <summary>Every photo of the project with its latest submitted labels.</summary>
    Task<IReadOnlyList<LabeledImage>> GetLabelsAsync(string projectId, CancellationToken cancellationToken);

    /// <summary>Where a person opens the project in the browser.</summary>
    Uri ProjectUrl(string projectId);

    /// <summary>Deleting a missing project is not an error.</summary>
    Task DeleteProjectAsync(string projectId, CancellationToken cancellationToken);
}
