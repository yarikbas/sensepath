namespace SensePath.Training.Domain;

/// <summary>Detector quality on the validation photos, all 0..1 (mAP: mean average precision).</summary>
public sealed record ModelMetrics(double Map50, double Map50To95, double Precision, double Recall)
{
    public ModelMetrics Validate()
    {
        double[] all = [Map50, Map50To95, Precision, Recall];
        return all.All(v => v is >= 0 and <= 1) ? this : throw new DomainException("InvalidMetrics", "Metrics must be between 0 and 1.");
    }
}
