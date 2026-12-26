import io
import os
from pathlib import Path

import numpy as np
import pytest
import soundfile

from sensepath_speech.voice import RATE, HolosSpeaker, NothingToSay, finished, mp3, sayable


def test_a_text_without_a_letter_or_a_digit_cannot_be_said() -> None:
    for text in ("", "  ", "…", "🙂", "?!"):
        with pytest.raises(NothingToSay):
            sayable(text)


def test_signs_the_voice_does_not_know_are_left_out() -> None:
    assert sayable("Ключі 🙂 ✓ від дачі") == sayable("Ключі від дачі")


def test_a_text_ends_like_a_sentence() -> None:
    assert sayable("Чашка").endswith(".")
    assert sayable("Чашка?").endswith("?")


def test_silence_around_a_phrase_is_cut_and_the_loudness_is_even() -> None:
    tone = 0.02 * np.sin(np.arange(RATE) * 0.05).astype("float32")
    sound = finished(np.concatenate([np.zeros(RATE, "float32"), tone, np.zeros(RATE, "float32")]))

    assert len(sound) < 1.1 * RATE
    assert np.sqrt(np.mean(sound**2)) == pytest.approx(0.08, rel=0.2)


def test_the_sound_is_an_mp3() -> None:
    sound, rate = soundfile.read(io.BytesIO(mp3(np.zeros(RATE, "float32"))))
    assert rate == RATE
    assert len(sound) >= RATE


@pytest.mark.model
@pytest.mark.skipif("SPEECH_MODEL" not in os.environ, reason="SPEECH_MODEL is the folder with HolosTTS")
def test_the_real_voice_says_a_name() -> None:
    speaker = HolosSpeaker(Path(os.environ["SPEECH_MODEL"]))

    sound, rate = soundfile.read(io.BytesIO(speaker.say("Ключі від дачі")))

    assert rate == RATE
    assert 0.5 < len(sound) / rate < 3
    assert np.abs(sound).max() > 0.1
