namespace SensePath.Training.Domain;

/// <summary>
/// The counts behind <see cref="ModelMetrics"/>, for every class. They come from the computer that trained the model,
/// which may belong to anybody, so <see cref="Validate"/> lets in only what can be true.
/// </summary>
/// <param name="Threshold">From this certainty on the device speaks; every count but the curve is for it.</param>
/// <param name="Photos">Photos the model was checked on; it did not learn from them.</param>
/// <param name="Classes">One per label, in label order.</param>
/// <param name="Curve">The same counts for all classes together at other certainties, ascending.</param>
public sealed record ModelEvaluation(
    double Threshold,
    int Photos,
    double Map75,
    IReadOnlyList<ClassQuality> Classes,
    IReadOnlyList<ThresholdPoint> Curve,
    IReadOnlyList<Confusion> Confusions)
{
    public const int MaxCurvePoints = 100;
    public const int MaxCount = 1_000_000;

    public double Precision => Shares.Of(Classes.Sum(c => c.Found), Classes.Sum(c => c.Named));

    public double Recall => Shares.Of(Classes.Sum(c => c.Found), Classes.Sum(c => c.Objects));

    public ModelEvaluation Validate(IReadOnlyList<string> labels)
    {
        var known = labels.ToHashSet(StringComparer.Ordinal);
        var ok = Classes is not null && Curve is not null && Confusions is not null
            && Shares.IsShare(Threshold) && Shares.IsShare(Map75) && IsCount(Photos)
            && Classes.All(c => c is not null) && Classes.Select(c => c.Label).SequenceEqual(labels, StringComparer.Ordinal)
            && Classes.All(c => IsCount(c.Objects) && IsCount(c.Named) && c.Found >= 0 && c.Found <= Math.Min(c.Objects, c.Named) && Shares.IsShare(c.Ap50))
            && Curve.Count <= MaxCurvePoints
            && Curve.All(p => p is not null && Shares.IsShare(p.Threshold) && IsCount(p.Named) && p.Found >= 0 && p.Found <= p.Named && p.Found <= Classes.Sum(c => (long)c.Objects))
            && Curve.Zip(Curve.Skip(1)).All(pair => pair.First.Threshold < pair.Second.Threshold)
            && Confusions.All(c => c is not null && c.Label != c.NamedAs && known.Contains(c.Label) && known.Contains(c.NamedAs) && c.Count > 0 && IsCount(c.Count))
            && Confusions.DistinctBy(c => (c.Label, c.NamedAs)).Count() == Confusions.Count;
        return ok ? this : throw new DomainException("InvalidMetrics", "The evaluation does not fit the model.");
    }

    private static bool IsCount(int value) => value is >= 0 and <= MaxCount;
}

/// <param name="Objects">Objects of the class on the photos.</param>
/// <param name="Found">How many of them the model found.</param>
/// <param name="Named">How many times the model named the class, rightly or not.</param>
public sealed record ClassQuality(string Label, int Objects, int Found, int Named, double Ap50)
{
    public double Precision => Shares.Of(Found, Named);

    public double Recall => Shares.Of(Found, Objects);

    public double F1 => Shares.F1(Precision, Recall);
}

public sealed record ThresholdPoint(double Threshold, int Found, int Named);

/// <summary>Objects of one class that the model called by the name of another.</summary>
public sealed record Confusion(string Label, string NamedAs, int Count);
