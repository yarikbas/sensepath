namespace SensePath.Devices.Domain;

/// <summary>How the wearable says how sure it is: "maybe keys" or "keys, 60 percent".</summary>
public enum UncertaintyFormat
{
    Words = 0,
    Percent = 1,
}

/// <summary>How the wearable says where a thing is: "left, 2 metres" or "at two o'clock".</summary>
public enum DirectionFormat
{
    Sides = 0,
    Clock = 1,
}

/// <summary>
/// Everything a user can tune on their wearable (decisions log 11.7, 11.8). Saved as a whole; every
/// save is a new <see cref="ConfigVersion"/>.
/// </summary>
public sealed record DeviceSettings(
    string Language,
    string Voice,
    double SpeechRate,
    int Volume,
    UncertaintyFormat Uncertainty,
    double ConfidenceThreshold,
    DirectionFormat Direction,
    IReadOnlyList<string> ActiveClasses,
    IReadOnlyDictionary<string, string> Joystick)
{
    public const int MaxActiveClasses = 200;

    /// <summary>The voice of each language; the device has only these.</summary>
    public static readonly IReadOnlyDictionary<string, string> Voices = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["uk"] = "uk_UA-ukrainian_tts-medium",
        ["en"] = "en_US-lessac-medium",
    };

    /// <summary>Joystick gestures: five directions, each short or held, plus double and 5-second press of the centre.</summary>
    public static readonly IReadOnlySet<string> Gestures = new HashSet<string>(StringComparer.Ordinal)
    {
        "up", "down", "left", "right", "center",
        "hold-up", "hold-down", "hold-left", "hold-right", "hold-center",
        "double-center", "long-center",
    };

    /// <summary>The layout from decisions log 11.8; every action must have exactly one gesture.</summary>
    public static readonly IReadOnlyDictionary<string, string> DefaultJoystick = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["previousMode"] = "up",
        ["nextMode"] = "down",
        ["scrollBack"] = "left",
        ["scrollForward"] = "right",
        ["confirm"] = "center",
        ["volumeUp"] = "hold-up",
        ["volumeDown"] = "hold-down",
        ["cancel"] = "hold-left",
        ["repeat"] = "hold-right",
        ["pushToTalk"] = "hold-center",
        ["status"] = "double-center",
        ["powerOff"] = "long-center",
    };

    public static IReadOnlyCollection<string> JoystickActions => (IReadOnlyCollection<string>)DefaultJoystick.Keys;

    public static DeviceSettings Default { get; } = new(
        Language: "uk",
        Voice: Voices["uk"],
        SpeechRate: 1.0,
        Volume: 80,
        Uncertainty: UncertaintyFormat.Words,
        ConfidenceThreshold: 0.5,
        Direction: DirectionFormat.Sides,
        ActiveClasses: [],
        Joystick: DefaultJoystick);

    /// <summary>Throws <see cref="DomainException"/> with a code naming the first wrong field.</summary>
    public void Validate()
    {
        if (Language is null || !Voices.TryGetValue(Language, out var voice))
        {
            throw new DomainException("InvalidLanguage", $"Language must be one of {string.Join(", ", Voices.Keys)}.");
        }

        if (Voice != voice)
        {
            throw new DomainException("InvalidVoice", $"The voice of this language is {voice}.");
        }

        if (SpeechRate is < 0.5 or > 2.0)
        {
            throw new DomainException("InvalidSpeechRate", "Speech rate must be between 0.5 and 2.");
        }

        if (Volume is < 0 or > 100)
        {
            throw new DomainException("InvalidVolume", "Volume must be between 0 and 100.");
        }

        if (ConfidenceThreshold is < 0.2 or > 0.95)
        {
            throw new DomainException("InvalidThreshold", "Confidence threshold must be between 0.2 and 0.95.");
        }

        if (ActiveClasses is null || ActiveClasses.Count > MaxActiveClasses || ActiveClasses.Any(string.IsNullOrWhiteSpace)
            || ActiveClasses.Distinct(StringComparer.Ordinal).Count() != ActiveClasses.Count)
        {
            throw new DomainException("InvalidClasses", $"Up to {MaxActiveClasses} class keys, none empty or repeated.");
        }

        var actionsMatch = Joystick is not null && Joystick.Count == DefaultJoystick.Count && DefaultJoystick.Keys.All(Joystick.ContainsKey);
        var gesturesValid = actionsMatch && Joystick!.Values.All(Gestures.Contains) && Joystick.Values.Distinct(StringComparer.Ordinal).Count() == Joystick.Count;
        if (!actionsMatch || !gesturesValid)
        {
            throw new DomainException("InvalidJoystick", "Every joystick action needs its own known gesture.");
        }
    }
}
