namespace SensePath.Training.Domain;

/// <summary>Queued → Running → Succeeded | Failed; Cancelled from Queued or Running.</summary>
public enum JobStatus
{
    Queued = 0,
    Running = 1,
    Succeeded = 2,
    Failed = 3,
    Cancelled = 4,
}
