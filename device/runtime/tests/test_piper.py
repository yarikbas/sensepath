import subprocess
import wave

import numpy as np
import pytest

from sensepath_runtime.adapters import piper
from sensepath_runtime.adapters.piper import DEFAULT_VOICE, NoVoiceError, PiperSpeaker, piper_command, set_volume


class Player:
    def __init__(self) -> None:
        self.running = True

    def poll(self) -> int | None:
        return None if self.running else 0

    def terminate(self) -> None:
        self.running = False

    def wait(self, timeout: float | None = None) -> int:
        return 0


@pytest.fixture
def folders(tmp_path):
    voices = tmp_path / "voices"
    voices.mkdir()
    for name in (DEFAULT_VOICE, "en_US-amy-medium"):
        (voices / f"{name}.onnx").write_bytes(b"voice")
    return voices, tmp_path / "speech"


@pytest.fixture
def sound(monkeypatch):
    """Stands in for the Piper program and the sound card."""

    class Sound:
        broken_voices: tuple[str, ...] = ()
        used: list[str] = []
        played: list[bytes] = []

    sound = Sound()
    sound.used, sound.played = [], []

    def run(command, input, **_):
        voice = command[command.index("--model") + 1]
        sound.used.append(voice)
        if any(b in voice for b in sound.broken_voices):
            raise subprocess.CalledProcessError(1, command)
        write_wav(command[-1], [1000, -1000])

    def play(path):
        sound.played.append(read_wav(path))
        return Player()

    monkeypatch.setattr(piper.subprocess, "run", run)
    monkeypatch.setattr(piper, "_play", play)
    return sound


def write_wav(path, samples) -> None:
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(22050)
        wav.writeframes(np.array(samples, dtype="<i2").tobytes())


def read_wav(path) -> list[int]:
    with wave.open(str(path), "rb") as wav:
        return np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").tolist()


def test_piper_command_uses_the_voice_and_rate(tmp_path):
    cmd = piper_command("piper", tmp_path / "voice.onnx", rate=2.0, output=tmp_path / "a.wav")

    assert cmd == [
        "piper",
        "--model",
        str(tmp_path / "voice.onnx"),
        "--length_scale",
        "0.5",
        "--output_file",
        str(tmp_path / "a.wav"),
    ]


def test_speaks_with_the_chosen_voice_at_the_chosen_volume(folders, sound):
    speaker = PiperSpeaker("en_US-amy-medium", *folders)
    speaker.configure(volume=50, rate=1.0)

    speaker.say("Hello")

    assert "en_US-amy-medium" in sound.used[0]
    assert sound.played == [[500, -500]]


@pytest.mark.parametrize("voice", ["uk_UA-missing", "../../secret", ""])
def test_an_unknown_voice_becomes_the_default_one(folders, sound, voice):
    PiperSpeaker(voice, *folders).say("Привіт")

    assert [DEFAULT_VOICE in used for used in sound.used] == [True]


def test_a_voice_outside_the_folder_is_never_opened(folders, sound):
    voices, _ = folders
    (voices.parent / "secret.onnx").write_bytes(b"x")

    PiperSpeaker("../secret", *folders).say("Привіт")

    assert "secret" not in sound.used[0]


def test_says_at_once_that_no_voice_is_installed(tmp_path):
    with pytest.raises(NoVoiceError, match="voice"):
        PiperSpeaker("uk_UA-missing", tmp_path, tmp_path / "speech")


def test_a_broken_voice_is_replaced_by_the_default_one(folders, sound):
    sound.broken_voices = ("amy",)

    PiperSpeaker("en_US-amy-medium", *folders).say("Hello")

    assert len(sound.played) == 1
    assert DEFAULT_VOICE in sound.used[-1]


def test_a_failure_of_piper_beeps_and_does_not_stop_the_device(folders, sound, capsys):
    sound.broken_voices = (DEFAULT_VOICE,)

    PiperSpeaker(DEFAULT_VOICE, *folders).say("Привіт")

    assert "\a" in capsys.readouterr().out


def test_spoken_files_are_removed(folders, sound):
    speaker = PiperSpeaker(DEFAULT_VOICE, *folders)
    for _ in range(5):
        speaker.say("Привіт")

    assert len(list(folders[1].iterdir())) == 1


def test_a_prepared_page_waits_while_something_else_is_said(folders, sound):
    speaker = PiperSpeaker(DEFAULT_VOICE, *folders)
    play = speaker.prepare("Довга сторінка")
    assert sound.played == []

    speaker.say("Гучність 50.")
    speaker.configure(volume=50, rate=1.0)
    play()

    assert sound.played == [[800, -800], [500, -500]]
    speaker.say("Далі")
    assert len(list(folders[1].iterdir())) == 1


def test_an_abandoned_page_does_not_take_the_other_one_away(folders, sound, capsys):
    speaker = PiperSpeaker(DEFAULT_VOICE, *folders)
    play = speaker.prepare("Потрібна сторінка")
    speaker.prepare("Кинута сторінка")

    play()

    assert sound.played == [[800, -800]]
    assert "\a" not in capsys.readouterr().out
    assert len(list(folders[1].iterdir())) == 1


def test_a_clock_with_large_steps_does_not_mix_the_files(folders, sound, monkeypatch):
    # Two files within one tick of the Windows clock.
    monkeypatch.setattr("time.time_ns", lambda: 1)
    speaker = PiperSpeaker(DEFAULT_VOICE, *folders)
    speaker.configure(volume=50, rate=1.0)
    play = speaker.prepare("Довга сторінка")
    speaker.say("Гучність 50.")

    play()

    assert sound.played == [[500, -500], [500, -500]]


def test_a_long_page_has_more_time(folders, monkeypatch):
    waited = []

    def run(command, timeout, **_):
        waited.append(timeout)
        write_wav(command[-1], [1])

    monkeypatch.setattr(piper.subprocess, "run", run)
    PiperSpeaker(DEFAULT_VOICE, *folders).prepare("слово " * 400)

    assert waited[0] >= 100


def test_knows_whether_the_sentence_is_still_heard(folders, sound):
    speaker = PiperSpeaker(DEFAULT_VOICE, *folders)
    assert not speaker.speaking()
    speaker.say("Привіт")
    assert speaker.speaking()
    speaker.stop()
    assert not speaker.speaking()


def test_volume_scales_the_samples(tmp_path):
    path = tmp_path / "a.wav"
    write_wav(path, [32767, -32768, 100])

    set_volume(path, 20)

    assert read_wav(path) == [6553, -6554, 20]
