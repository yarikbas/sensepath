"""Every phrase the device understands, written out for speech recognition.

A small offline model that may hear any word of the language mostly hears a wrong one: of 186 recordings of commands 58
were right. When it only chooses from this list, 152 are (README, "Voice commands").
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence

from .spoken_names import MINE, spoken_number

#: «Моя сумка» and «мою сумку» are asked for alike. The wrong ones do no harm, nobody says them.
_MY = {"uk": ("мої", "мій", "моя", "моє"), "en": ("my",)}
_MY_WHEN_ASKED_FOR = "мою"


def what_can_be_said(language: str, commands: Mapping[str, Sequence[str]], names: Iterable[str]) -> tuple[str, ...]:
    """``commands``: action -> phrases, where those of "find" need a thing after them; ``names``: of the things."""
    phrases = [phrase for action, said in commands.items() if action != "find" for phrase in said]
    for name in names:
        words = _words(language, name)
        if words is None:
            continue
        phrases += [f"{verb} {thing}" for thing in _forms(language, words) for verb in commands["find"]]
    return tuple(dict.fromkeys(phrases))


def _words(language: str, name: str) -> list[str] | None:
    """None when there is a number that has no words here."""
    said: list[str] = []
    for word in re.findall(r"[\w']+", re.sub("[’ʼ`]", "'", name.lower())):
        number = spoken_number(language, int(word)) if word.isdecimal() else word
        if number is None:
            return None
        said.append(number)
    return said or None


def _forms(language: str, words: list[str]) -> list[str]:
    name = " ".join(words)
    asked_for = " ".join(_accusative(word) for word in words) if language == "uk" else name
    if any(word in MINE for word in words):
        return [name, asked_for]
    forms = [name, asked_for, *(f"{my} {name}" for my in _MY.get(language, ()))]
    return [*forms, f"{_MY_WHEN_ASKED_FOR} {asked_for}"] if asked_for != name else forms


def _accusative(word: str) -> str:
    """«Сумка», «синя» → «сумку», «синю». Other things keep their form when they are asked for."""
    return {"а": f"{word[:-1]}у", "я": f"{word[:-1]}ю"}.get(word[-1], word)
