namespace SensePath.Identity.Application.Abstractions;

/// <summary>Port for the voice that says the words of a spoken password in the letter.</summary>
public interface IRecordedVoice
{
    /// <summary>An MP3 file with the words said twice, or null when the voice does not speak this language.</summary>
    byte[]? SayPassword(string language, IReadOnlyList<string> words);
}
