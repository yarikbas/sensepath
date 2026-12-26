"""Records what the site says in Ukrainian into public/voice/uk/.

Most browsers have no Ukrainian voice, and a good one is too heavy for a browser (323 MB). So it speaks
here, once, and the site plays the recordings. Run it again after a change of texts: only new
pieces are recorded, and those no longer needed are deleted. Without it a changed text is still read,
word by word.

The voice is the one of the speech service (../speech), which says at once what nobody could record: the names
people give and what support writes. Download its model (see voice.py there), then:

    uv run --project ../speech tools/voice/record.py <folder of the model>
"""

import hashlib
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from sensepath_speech.voice import Voice, check, finished, mp3, sounds_of
from sensepath_speech.words import unstressed_words
from texts import HERE, recordings

OUT = HERE.parents[1] / "public/voice/uk"
# Part of every name: a change here records everything again.
RECIPE = "speaker-36 int8 speed-1 mp3 lead v4"


def name_of(sounds: str) -> str:
    return hashlib.sha256(f"{RECIPE} {sounds}".encode()).hexdigest()[:12]


_voice: Voice | None = None


def record(folder: Path, sounds: str) -> None:
    global _voice
    _voice = _voice or Voice(folder)
    path = OUT / f"{name_of(sounds)}.mp3"
    unfinished = path.with_suffix(".part")
    unfinished.write_bytes(mp3(finished(_voice.say(sounds))))
    unfinished.rename(path)


def main(folder: Path) -> None:
    check(folder)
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
