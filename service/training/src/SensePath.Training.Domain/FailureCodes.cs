namespace SensePath.Training.Domain;

/// <summary>Failures the service itself finds. Pages translate them; anything else in <see cref="TrainingJob.Error"/> is the worker's own words.</summary>
public static class FailureCodes
{
    public const string NoSignOfLife = nameof(NoSignOfLife);
    public const string NobodyTookIt = nameof(NobodyTookIt);
    public const string ComputerDisconnected = nameof(ComputerDisconnected);

    /// <summary>What was measured on the model cannot be true.</summary>
    public const string InvalidResult = nameof(InvalidResult);

    /// <summary>Reported by a worker: fewer than two photos are left, so there is nothing to check the model on.</summary>
    public const string TooFewPhotos = nameof(TooFewPhotos);

    /// <summary>Reported by a worker: no photo of one of the things could be loaded.</summary>
    public const string PhotosMissing = nameof(PhotosMissing);

    public static bool Contains(string? error) => error is NoSignOfLife or NobodyTookIt or ComputerDisconnected or InvalidResult or TooFewPhotos or PhotosMissing;
}
