using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Infrastructure.Email;

/// <summary>
/// Adapter: puts the sound together from recordings that are part of this assembly (Email/Voice), so the words of a
/// password are given to no speech service. All of them are MP3 frames of one kind without a header of the file, so one
/// after another they make one sound. service/web/tools/voice/letter.py records them.
/// </summary>
internal sealed class RecordedVoice : IRecordedVoice
{
    public byte[]? SayPassword(string language, IReadOnlyList<string> words)
    {
        using var sound = new MemoryStream();
        foreach (var piece in (string[])["_start", .. words, "_again", .. words, "_end"])
        {
            using var recording = typeof(RecordedVoice).Assembly.GetManifestResourceStream($"voice/{language}/{piece}.mp3");
            if (recording is null)
            {
                return null;
            }

            recording.CopyTo(sound);
        }

        return sound.ToArray();
    }
}
