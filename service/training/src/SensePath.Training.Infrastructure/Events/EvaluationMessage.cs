using SensePath.Training.Domain;
using Proto = SensePath.Contracts.Training.V1;

namespace SensePath.Training.Infrastructure.Events;

/// <summary>The evaluation as it travels in events.</summary>
internal static class EvaluationMessage
{
    public static ModelEvaluation? Read(Proto.ModelEvaluation? e) => e is null ? null : new(
        e.Threshold,
        e.Photos,
        e.Map75,
        [.. e.Classes.Select(c => new ClassQuality(c.Label, c.Objects, c.Found, c.Named, c.Ap50))],
        [.. e.Curve.Select(p => new ThresholdPoint(p.Threshold, p.Found, p.Named))],
        [.. e.Confusions.Select(c => new Confusion(c.Label, c.NamedAs, c.Count))]);

    public static Proto.ModelEvaluation? Write(ModelEvaluation? e) => e is null ? null : new()
    {
        Threshold = e.Threshold,
        Photos = e.Photos,
        Map75 = e.Map75,
        Classes = { e.Classes.Select(c => new Proto.ClassQuality { Label = c.Label, Objects = c.Objects, Found = c.Found, Named = c.Named, Ap50 = c.Ap50 }) },
        Curve = { e.Curve.Select(p => new Proto.ThresholdPoint { Threshold = p.Threshold, Found = p.Found, Named = p.Named }) },
        Confusions = { e.Confusions.Select(c => new Proto.Confusion { Label = c.Label, NamedAs = c.NamedAs, Count = c.Count }) },
    };
}
