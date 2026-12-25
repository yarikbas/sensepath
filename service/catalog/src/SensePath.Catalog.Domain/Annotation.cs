namespace SensePath.Catalog.Domain;

/// <summary>
/// One object marked on a photo: a box in fractions of the photo's width and height (0..1, from the
/// top-left corner), so it does not depend on the photo's pixel size.
/// </summary>
public sealed class Annotation
{
    // Labeling tools round coordinates; this much over the edge is clipped instead of refused.
    private const double Tolerance = 1e-3;

    private Annotation()
    {
    }

    public Guid Id { get; private set; }

    public Guid DatasetId { get; private set; }

    public Guid ImageId { get; private set; }

    public Guid ClassId { get; private set; }

    public double X { get; private set; }

    public double Y { get; private set; }

    public double Width { get; private set; }

    public double Height { get; private set; }

    public void ReplaceClass(Guid classId, Guid replacement) => ClassId = ClassId == classId ? replacement : ClassId;

    public static Annotation Create(Guid datasetId, Guid imageId, Guid classId, double x, double y, double width, double height)
    {
        var valid = x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 + Tolerance && y + height <= 1 + Tolerance;
        if (!valid)
        {
            throw new DomainException("InvalidBox", "The box must lie inside the photo.");
        }

        return new Annotation
        {
            Id = Guid.CreateVersion7(),
            DatasetId = datasetId,
            ImageId = imageId,
            ClassId = classId,
            X = x,
            Y = y,
            Width = Math.Min(width, 1 - x),
            Height = Math.Min(height, 1 - y),
        };
    }
}
