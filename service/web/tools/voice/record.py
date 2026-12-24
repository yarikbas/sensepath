# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "onnxruntime", "soundfile"]
# ///
"""Records what the site says in Ukrainian into public/voice/uk/.

Most browsers have no Ukrainian voice, and a good one is too heavy for a browser (323 MB). So it speaks
here, once, and the site plays the recordings. Run it again after a change of texts: only new
pieces are recorded, and those no longer needed are deleted. Without it a changed text is still read,
word by word.

The voice is HolosTTS, speaker 36 (MIT, https://huggingface.co/patriotyk/HolosTTS). Download the
folder `onnx-int8` of revision 5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f, then:

    uv run tools/voice/record.py <folder>
"""

import hashlib
import json
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import onnxruntime
import soundfile
from texts import HERE, recordings
from words import phonemes, unstressed_words

HASHES = {
    "encoder.onnx": "1dbb302b305c57c40a77d08b512214fa1714561aba9dda188b45da2e79d1b1a9",
    "prosody.onnx": "2d2b33b32bf5584c837af24c4c8b4cf4f7a0370256ea72908a4cc3216d2f650c",
    "decoder.onnx": "e112001b5d1bb3849545e8df814cfdeb1060eabeb3e60e197e7d1c3cbbd925c3",
    "holos_onnx.json": "a9480fa95168180683d5502694227ffa6518743f3ef2352ae02aac46bb6c407d",
    "voices.npz": "5124ef2311e03c89228cc62ffdf8cefd88f8c07f0d8161063a03538af8f1b436",
}
SPEAKER = "Speaker_36"
RATE = 24_000
OUT = HERE.parents[1] / "public/voice/uk"
LOUDNESS = 0.08
SILENCE = 0.004
MARGIN = RATE // 25
# The model starts everything with a vowel of its own ("вчитає" for "читає"). So a word goes first and
# is cut off where the voice is quietest. After some words it makes no pause; then another one is tried.
LEADS = [phonemes(word) for word in ("до+бре. ", "ну. ", "та. ")]
QUIET = 0.004
FRAME = RATE // 200
# Where the pause is looked for: this many frames before the place where the model puts the first sound.
PAUSE = (75, 20)
# Part of every name: a change here records everything again.
RECIPE = "speaker-36 int8 speed-1 mp3 lead v3"


class Voice:
    def __init__(self, folder: Path) -> None:
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 1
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
        best, least = None, np.inf
        for lead in LEADS:
            sound, start = self._speak(lead + sounds, len(lead))
            sound, noise = without_lead(sound, start)
            if noise < least:
                best, least = sound, noise
            if noise < QUIET:
                break
        return best

    def _speak(self, sounds: str, before: int) -> tuple[np.ndarray, int]:
        """The voice and about where the sound number `before` starts in it."""
        tokens = np.array([[0, *(self.ids[s] for s in sounds), 0]], "int64")
        acoustic, prosodic, durations = self.encoder.run(
            None, {"tokens": tokens, "voice": self.speaker, "speed": np.ones(1, "float32")}
        )
        frames = np.repeat(np.arange(tokens.shape[1]), durations[0].astype(int)).astype("int64")
        f0, energy = self.prosody.run(
            None, {"prosodic_tokens": prosodic, "frame_to_token": frames, "voice": self.speaker}
        )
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
        start = int(durations[0][: 1 + before].sum()) * len(sound) // len(frames)
        return sound, start


def without_lead(sound: np.ndarray, start: int) -> tuple[np.ndarray, float]:
    """What comes after the pause before `start`, and how loud that pause is."""
    whole = sound[: len(sound) // FRAME * FRAME].reshape(-1, FRAME)
    loudness = np.convolve(np.sqrt((whole**2).mean(1)), np.ones(3) / 3, "same")
    first = max(0, start // FRAME - PAUSE[0])
    pause = loudness[first : start // FRAME - PAUSE[1]]
    quiet = np.flatnonzero(pause <= max(pause.min() * 1.5, QUIET))
    sound = sound[(first + quiet[-1]) * FRAME :].copy()
    sound[:FRAME] *= np.linspace(0, 1, FRAME)
    return sound, float(pause.min())


def finished(sound: np.ndarray) -> np.ndarray:
    """Without silence around it and as loud as the others."""
    loud = np.flatnonzero(np.abs(sound) > SILENCE)
    sound = sound[max(0, loud[0] - MARGIN) : loud[-1] + MARGIN]
    voiced = sound[np.abs(sound) > SILENCE]
    gain = min(LOUDNESS / np.sqrt(np.mean(voiced**2)), 0.95 / np.abs(sound).max())
    return sound * gain


def sounds_of(said: str) -> str:
    return phonemes(said if re.search(r"[.!?…:]$", said) else f"{said}.")


def name_of(sounds: str) -> str:
    return hashlib.sha256(f"{RECIPE} {sounds}".encode()).hexdigest()[:12]


_voice: Voice | None = None


def record(folder: Path, sounds: str) -> None:
    global _voice
    _voice = _voice or Voice(folder)
    path = OUT / f"{name_of(sounds)}.mp3"
    unfinished = path.with_suffix(".part")
    soundfile.write(
        unfinished,
        finished(_voice.say(sounds)),
        RATE,
        format="MP3",
        bitrate_mode="CONSTANT",
        compression_level=0.86,
    )
    unfinished.rename(path)


def main(folder: Path) -> None:
    for name, expected in HASHES.items():
        if hashlib.sha256((folder / name).read_bytes()).hexdigest() != expected:
            sys.exit(f"{name} is not the version this script was made for")
    said = recordings()
    unknown = sorted({word for text in said.values() for word in unstressed_words(text)})
    if unknown:
        sys.exit("Add these words to stress.txt, '+' after the stressed vowel: " + " ".join(unknown))
    clips = {key: sounds_of(text) for key, text in said.items()}
    OUT.mkdir(parents=True, exist_ok=True)
    needed = {name_of(sounds): sounds for sounds in clips.values()}
    for old in OUT.glob("*.mp3"):
        if old.stem not in needed:
            old.unlink()
    missing = [sounds for name, sounds in needed.items() if not (OUT / f"{name}.mp3").exists()]
    with ProcessPoolExecutor(os.cpu_count()) as pool:
        for done, _ in enumerate(pool.map(record, [folder] * len(missing), missing), 1):
            if done % 100 == 0:
                print(f"{done} of {len(missing)}", flush=True)
    index = {key: name_of(sounds) for key, sounds in sorted(clips.items())}
    (OUT / "clips.json").write_text(json.dumps(index, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print(f"{len(index)} texts, {len(needed)} recordings, {len(missing)} new")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
