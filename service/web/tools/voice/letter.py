# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "onnxruntime", "soundfile"]
# ///
"""Records the words of the spoken password for the sound file of the letter (identity service).

The voice is the one of the site, see record.py. The service puts a letter together from these pieces
by writing them one after another, so a piece is nothing but MP3 frames of one kind, with its pause at
the end. Run it again after a change of the words in SpokenCode.cs. letter.txt has their stress and, for
the words that came out unclear, another length of the pause before them (see LONGER):

    uv run tools/voice/letter.py <folder of the model> ../identity/src/SensePath.Identity.Infrastructure/Email/Voice/uk
"""

import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import soundfile
from record import FRAME, LEAD, QUIET, RATE, Voice, finished, sounds_of
from texts import HERE

PHRASES = {
    "_start": "Ваш голосови+й паро+ль",
    "_again": "Повто+рюю",
    "_end": "Поверні+ться на сайт і скажі+ть ці три сло+ва",
}
# A word alone comes out worse than a sentence: a part of the lead stays before it ("преслива" for "слива")
# or its first sound is lost ("мерека" for "смерека"). A longer pause after the lead leaves room for a clean
# cut; with a much longer one the model puts something of its own into it. Sentences of the site gain nothing.
LONGER = 20
# So many of our frames are in one of the model.
MODEL_FRAME = 5
PAUSE = np.zeros(RATE * 6 // 10, "float32")

_voice: Voice | None = None


def alone(voice: Voice, sounds: str, longer: int) -> np.ndarray:
    """The sounds from the middle of the silence before them."""
    sound, start = voice.speak(LEAD + sounds, len(LEAD), longer)
    whole = sound[: len(sound) // FRAME * FRAME].reshape(-1, FRAME)
    loudness = np.convolve(np.sqrt((whole**2).mean(1)), np.ones(3) / 3, "same")
    first = max(0, start // FRAME - longer * MODEL_FRAME)
    pause = loudness[first : start // FRAME]
    quiet = np.flatnonzero(pause <= max(pause.min() * 1.5, QUIET))
    sound = sound[(first + quiet[len(quiet) // 2]) * FRAME :].copy()
    sound[:FRAME] *= np.linspace(0, 1, FRAME)
    return sound


def record(folder: Path, path: Path, said: str, longer: int) -> None:
    global _voice
    _voice = _voice or Voice(folder)
    sound = np.concatenate([finished(alone(_voice, sounds_of(said.lower()), longer)), PAUSE])
    soundfile.write(path, sound, RATE, format="MP3", bitrate_mode="CONSTANT", compression_level=0.86)


def main(folder: Path, out: Path) -> None:
    lines = (HERE / "letter.txt").read_text(encoding="utf-8").splitlines()
    words = {said.replace("+", ""): (said, int(*pause or [LONGER])) for said, *pause in map(str.split, lines)}
    pieces = {name: (said, LONGER) for name, said in PHRASES.items()} | words
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.mp3"):
        old.unlink()
    paths = [out / f"{name}.mp3" for name in pieces]
    with ProcessPoolExecutor(os.cpu_count()) as pool:
        list(pool.map(record, [folder] * len(pieces), paths, *zip(*pieces.values(), strict=True)))
    print(f"{len(pieces)} recordings")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
