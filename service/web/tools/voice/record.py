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

from sensepath_speech.voice import LEAD, RATE, Voice, check, finished, mp3, sounds_of, without_lead
from sensepath_speech.words import stressed, unstressed_words
from texts import HERE, recordings

OUT = HERE.parents[1] / "public/voice/uk"
# Part of every name: a change here records everything again.
RECIPE = "speaker-36 int8 speed-1 mp3 lead v4"


# In these short recordings the model predicts the first sound too late. Leave
# a longer pause after the lead and look for the cut 200 ms earlier.
EARLY_START = {
    sounds_of(stressed(word))
    for word in """
    екран екрана екрані епох епоха окреме окуляри описано
    оплат оплата оплати оплатив оплатити оплату оплатіть оплачено оплачені оплачують оплачуєте
    опубліковано опублікованою опубліковану опубліковані опублікувати опублікуйте опустіть
    отримав отримайте отримати отримає отримуватимете отримує отримують очистити
    скаже скажете скажу скажіть сказав сказали сказане сказати скасовано скасовувати скасувати
    скасуй скасуйте скопійовано скопіюйте скористайтеся спам справа спроб спробуйте спокійно
    справжні вказали верхньому відстані відіжме впізнає впізнавати дії зверху ззаду
    має менше мною мовчав надто нею ними рівно шлях шляху шукав шукати шукаю шукає шукаєте
    упевнені упізнавав упізнавала упізнавати упізнаватиме упізнає утримання утримуйте
    """.split()
} | {sounds_of("скажі+ть їх."), sounds_of("уже+ позна+чено.")}


def name_of(sounds: str) -> str:
    if sounds in EARLY_START:
        sounds = "pause24-early200 " + sounds
    return hashlib.sha256(f"{RECIPE} {sounds}".encode()).hexdigest()[:12]


_voice: Voice | None = None


def record(folder: Path, sounds: str) -> None:
    global _voice
    _voice = _voice or Voice(folder)
    path = OUT / f"{name_of(sounds)}.mp3"
    unfinished = path.with_suffix(".part")
    if sounds in EARLY_START:
        raw, start = _voice.speak(LEAD + sounds, len(LEAD), longer=24)
        wave = without_lead(raw, start - RATE // 5)
    else:
        wave = _voice.say(sounds)
    unfinished.write_bytes(mp3(finished(wave)))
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
    missing = [sounds for name, sounds in needed.items() if not (OUT / f"{name}.mp3").exists()]
    with ProcessPoolExecutor(os.cpu_count()) as pool:
        for done, _ in enumerate(pool.map(record, [folder] * len(missing), missing), 1):
            if done % 100 == 0:
                print(f"{done} of {len(missing)}", flush=True)
    index = {key: name_of(sounds) for key, sounds in sorted(clips.items())}
    (OUT / "clips.json").write_text(json.dumps(index, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    for old in OUT.glob("*.mp3"):
        if old.stem not in needed:
            old.unlink()
    print(f"{len(index)} texts, {len(needed)} recordings, {len(missing)} new")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
