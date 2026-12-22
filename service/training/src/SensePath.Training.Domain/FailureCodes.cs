namespace SensePath.Training.Domain;

/// <summary>Failures the service itself finds. Pages translate them; anything else in <see cref="TrainingJob.Error"/> is the worker's own words.</summary>
public static class FailureCodes
{
    public const string NoSignOfLife = nameof(NoSignOfLife);
    public const string NobodyTookIt = nameof(NobodyTookIt);
    public const string ComputerDisconnected = nameof(ComputerDisconnected);

    public static bool Contains(string? error) => error is NoSignOfLife or NobodyTookIt or ComputerDisconnected;
}
