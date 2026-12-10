namespace SensePath.Training.Domain;

/// <summary>A business rule was broken. <see cref="Code"/> is stable and shown to clients.</summary>
public sealed class DomainException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}
