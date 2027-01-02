"""Which pieces of the texts of the site are recorded and how the site finds them again."""

import json
import re
import unicodedata
from collections.abc import Iterator
from pathlib import Path

from sensepath_speech.words import STRESS, number, stressed

HERE = Path(__file__).parent
LANGUAGE_FILE = HERE.parents[1] / "public/i18n/uk.json"

# What people say to the site; the site itself never reads it aloud. Lists are left out anyway (see _texts), so a
# name of a key such as code.sayWords says nothing about it.
SILENT = (
    r"^(voice\.(commands|examples|foreignWords|heard)|dictation\.(commands|email|numbers|marks|capital)|latin|language)\b"
    r"|English$"
)
# One consonant is no sound by itself.
ALONE = {"в": "у", "з": "із", "й": "і", "б": "би"}

# The same as in src/app/core/voice/recorded/clips.ts.
TOKENS = re.compile(
    r"\d+|[^\W\d_]+(?:'[^\W\d_]+)*|[%@+]|(?<=\w)[._/:,-](?=\w)",
)


def key_of(text: str) -> str:
    """Pieces of a text without its punctuation: the address of a recording."""
    text = re.sub("[’ʼ`]", "'", unicodedata.normalize("NFC", text).lower())
    return " ".join(TOKENS.findall(text))


def _texts(node: object, path: str = "") -> list[str]:
    if re.search(SILENT, path):
        return []
    if isinstance(node, str):
        return [node]
    if isinstance(node, dict):
        return [t for name, child in node.items() for t in _texts(child, f"{path}.{name}".lstrip("."))]
    return []


def _commands(language: dict) -> list[str]:
    """What the site asks about when it has not heard a command well."""
    page = language["dictation"]["commands"]
    return [p for phrases in [*language["voice"]["commands"].values(), page["form"], page["where"]] for p in phrases]


def _pieces(text: str) -> list[str]:
    """Sentences, cut where the site puts in a name or a number."""
    return [
        sentence.strip()
        for span in re.split(r"\{\{.*?\}\}", text)
        for sentence in re.findall(r".+?(?:[.!?…]+»?(?=\s|$)|$)", span, re.DOTALL)
        if re.search(r"\w", sentence)
    ]


def _dates() -> Iterator[str]:
    """What the browser writes: "3 січня 2027 р. о 14:05". A number there is not said as a number."""
    for month in "січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня".split():
        yield from (f"{day} {month}" for day in range(1, 32))
    yield from (f"{year} р" for year in range(2025, 2036))


def recordings() -> dict[str, str]:
    """Address of a recording → what the voice says in it."""
    said: dict[str, str] = {}
    language = json.loads(LANGUAGE_FILE.read_text(encoding="utf-8"))
    texts = _texts(language)
    # These prompts have a placeholder, but on the way in we already know the button.
    example = language["assistantSwitch"]["hintTouchExample"]
    texts.extend(example.replace("{{name}}", language["home"][key]) for key in ("accountYes", "accountNo"))
    for key in ("sendForm", "sendFormTouch"):
        texts.append(language["dictation"][key].replace("{{button}}", language["auth"]["askForCode"]))
    for text in texts:
        for piece in _pieces(text):
            key = key_of(piece)
            if key:
                said.setdefault(key, stressed(ALONE.get(key, piece)))
    # "Ви мали на увазі «що тут є»?": the command is named in the middle of a sentence.
    for phrase in _commands(language):
        said.setdefault(key_of(phrase), stressed(phrase))
    # Single words, so that a changed or a new text is still read, only less smoothly.
    words = {w for t in texts for w in re.findall(r"[^\W\d_]+(?:[-'’ʼ][^\W\d_]+)*", t)}
    for word in sorted(words) + sorted(STRESS):
        key = key_of(word)
        if re.fullmatch("[а-яіїєґ' -]+", key):
            said.setdefault(key, stressed(ALONE.get(key, word)))
    for value in [*range(100), *range(100, 1000, 100), *range(1000, 10000, 1000)]:
        said[str(value)] = number(value)
    for hour in range(24):
        said[f"о {hour}"] = said[f"о {hour:02}"] = stressed(f"о {hour}:00")
    for said_as in _dates():
        said[key_of(said_as)] = stressed(said_as)
    for line in (HERE / "extra.txt").read_text(encoding="utf-8").splitlines():
        if " = " in line and not line.startswith("# "):
            written, sound = line.split(" = ")
            said[written if written[0] == "#" else key_of(written)] = sound.lower()
    return said
