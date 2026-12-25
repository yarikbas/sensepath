"""
HolosTTS, speaker 36 (MIT, https://huggingface.co/patriotyk/HolosTTS): folder `onnx-int8` of the revision
5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f. The recordings of the site are made with the same voice
(service/web/tools/voice), so what is said here sounds like the rest.
"""

import hashlib
import io
import json
import re
from pathlib import Path

import numpy as np
import onnxruntime
import soundfile

from .stress import with_stress
from .words import phonemes, stressed

HASHES = {
    "encoder.onnx": "1dbb302b305c57c40a77d08b512214fa1714561aba9dda188b45da2e79d1b1a9",
    "prosody.onnx": "2d2b33b32bf5584c837af24c4c8b4cf4f7a0370256ea72908a4cc3216d2f650c",
    "decoder.onnx": "e112001b5d1bb3849545e8df814cfdeb1060eabeb3e60e197e7d1c3cbbd925c3",
    "holos_onnx.json": "a9480fa95168180683d5502694227ffa6518743f3ef2352ae02aac46bb6c407d",
    "voices.npz": "5124ef2311e03c89228cc62ffdf8cefd88f8c07f0d8161063a03538af8f1b436",
}
SPEAKER = "Speaker_36"
RATE = 24_000
LOUDNESS = 0.08
SILENCE = 0.004
MARGIN = RATE // 25
# The model starts everything with a vowel of its own ("вчитає" for "читає"). So a word goes first and
# is cut off where the voice is quietest. After this one nothing of it is left behind.
LEAD = phonemes("до+бре. ")
QUIET = 0.004
FRAME = RATE // 200
# Where the pause is looked for: this many frames before the place where the model puts the first sound.
PAUSE = (75, 20)


class NothingToSay(ValueError):
    """The text has neither a letter nor a digit."""


def check(folder: Path) -> None:
    for name, expected in HASHES.items():
        with (folder / name).open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() != expected:
                raise ValueError(f"{name} is not the version this voice was made for")


class Voice:
    def __init__(self, folder: Path, threads: int = 1) -> None:
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        # The arena would keep the memory of the longest phrase for good.
        options.enable_cpu_mem_arena = False
        self.encoder, self.prosody, self.decoder = (
            onnxruntime.InferenceSession(folder / f"{name}.onnx", options, providers=["CPUExecutionProvider"])
            for name in ("encoder", "prosody", "decoder")
        )
        vocabulary = json.loads((folder / "holos_onnx.json").read_text(encoding="utf-8"))["vocab"]
        self.ids = {sound: i for i, sound in enumerate(vocabulary)}
        voices = np.load(folder / "voices.npz")
        names = [str(name) for name in voices["names"]]
        self.speaker = voices["values"][names.index(SPEAKER)][None].astype("float32")

    def say(self, sounds: str) -> np.ndarray:
        """The sounds as a wave, from their beginning."""
        return without_lead(*self.speak(LEAD + sounds, len(LEAD)))

    def speak(self, sounds: str, before: int, longer: int = 0) -> tuple[np.ndarray, int]:
        """The voice and about where the sound number `before` starts in it, after a `longer` pause."""
        tokens = np.array([[0, *(self.ids[s] for s in sounds), 0]], "int64")
        acoustic, prosodic, durations = self.encoder.run(
            None, {"tokens": tokens, "voice": self.speaker, "speed": np.ones(1, "float32")}
        )
        lengths = durations[0].astype(int)
        lengths[before] += longer
        frames = np.repeat(np.arange(tokens.shape[1]), lengths).astype("int64")
        f0, energy = self.prosody.run(None, {"prosodic_tokens": prosodic, "frame_to_token": frames, "voice": self.speaker})
        sound: np.ndarray = self.decoder.run(
            None,
            {
                "acoustic_tokens": acoustic,
                "frame_to_token": frames,
                "f0": f0,
                "energy": energy,
                "voice": self.speaker,
            },
        )[0][0]
        start = int(lengths[: 1 + before].sum()) * len(sound) // len(frames)
        return sound, start


def without_lead(sound: np.ndarray, start: int) -> np.ndarray:
    """What comes after the pause before `start`."""
    whole = sound[: len(sound) // FRAME * FRAME].reshape(-1, FRAME)
    loudness = np.convolve(np.sqrt((whole**2).mean(1)), np.ones(3) / 3, "same")
    first = max(0, start // FRAME - PAUSE[0])
    pause = loudness[first : start // FRAME - PAUSE[1]]
    quiet = np.flatnonzero(pause <= max(pause.min() * 1.5, QUIET))
    sound = sound[(first + quiet[-1]) * FRAME :].copy()
    sound[:FRAME] *= np.linspace(0, 1, FRAME)
    return sound


def finished(sound: np.ndarray) -> np.ndarray:
    """Without silence around it and as loud as the others."""
    loud = np.flatnonzero(np.abs(sound) > SILENCE)
    sound = sound[max(0, loud[0] - MARGIN) : loud[-1] + MARGIN]
    voiced = sound[np.abs(sound) > SILENCE]
    gain = min(LOUDNESS / np.sqrt(np.mean(voiced**2)), 0.95 / np.abs(sound).max())
    return sound * gain


def mp3(sound: np.ndarray) -> bytes:
    file = io.BytesIO()
    soundfile.write(file, sound, RATE, format="MP3", bitrate_mode="CONSTANT", compression_level=0.86)
    return file.getvalue()


def sounds_of(said: str) -> str:
    return phonemes(said if re.search(r"[.!?…:]$", said) else f"{said}.")


def sayable(text: str) -> str:
    """Any text as sounds the voice knows; what cannot be said is left out."""
    said = re.sub(r"[^а-яіїєґ'+\s,.:!?…]", " ", stressed(text, with_stress))
    if not re.search("[а-яіїєґ]", said):
        raise NothingToSay
    return sounds_of(re.sub(r"\s+", " ", said).strip())


class HolosSpeaker:
    """Adapter: says a text on the processor of this computer."""

    def __init__(self, folder: Path, threads: int = 1) -> None:
        check(folder)
        self._voice = Voice(folder, threads)

    def say(self, text: str) -> bytes:
        return mp3(finished(self._voice.say(sayable(text))))
