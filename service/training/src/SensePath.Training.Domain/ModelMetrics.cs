namespace SensePath.Training.Domain;

/// <summary>Detector quality on the validation photos, all 0..1 (mAP: mean average precision).</summary>
public sealed record ModelMetrics(double Map50, double Map50To95, double Precision, double Recall)
{
    private const double Rounding = 0.001;

    /// <summary>One number for "finds everything" and "says nothing wrong"; high only when both are.</summary>
    public double F1 => Shares.F1(Precision, Recall);

    /// <summary>The two numbers follow from the counts, so a page never shows one thing and the table under it another.</summary>
    public ModelMetrics With(ModelEvaluation? evaluation) =>
        evaluation is null ? this : this with { Precision = evaluation.Precision, Recall = evaluation.Recall };

    public ModelMetrics Validate()
    {
        double[] all = [Map50, Map50To95, Precision, Recall];
        // The stricter average counts only part of what the other one counts; a computer may round them.
        var ok = all.All(Shares.IsShare) && Map50To95 <= Map50 + Rounding;
        return ok ? this : throw new DomainException("InvalidMetrics", "Metrics must be between 0 and 1, and mAP50-95 not above mAP50.");
    }
}

internal static class Shares
{
    /// <summary>Not a number is no share either.</summary>
    public static bool IsShare(double value) => value is >= 0 and <= 1;

    public static double Of(int part, int whole) => whole == 0 ? 0 : (double)part / whole;

    public static double F1(double precision, double recall) => precision + recall == 0 ? 0 : 2 * precision * recall / (precision + recall);
}
