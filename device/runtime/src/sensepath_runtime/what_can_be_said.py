"""Every phrase the device understands, written out for speech recognition.

A small offline model that may hear any word of the language mostly hears a wrong one: of 186 recordings of commands 58
were right. When it only chooses from this list, 159 are (README, "Voice commands").
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence
from itertools import product

from .spoken_names import MINE, is_currency, is_number, spoken_number

#: After this one a Ukrainian name keeps its form: «де сумка», but «знайди сумку».
_WHERE = "де"
#: What follows them does not change, and it is not what the thing is.
_PREPOSITIONS = ("для", "на", "біля", "за", "від", "до", "з", "із", "в", "у", "під", "без")
_HRYVNIA_IS_SHE = {"один": "одна", "два": "дві"}


def what_can_be_said(language: str, commands: Mapping[str, Sequence[str]], names: Iterable[str]) -> tuple[str, ...]:
    """``commands``: action -> phrases, where those of "find" need a thing after them; ``names``: of the things."""
    phrases = [phrase for action, said in commands.items() if action != "find" for phrase in said]
    for name in names:
        words = _words(language, name)
        if words is not None:
            for verb, called in product(commands["find"], [words, *_shorter(language, words)]):
                phrases += [f"{verb} {thing}" for thing in _forms(language, called, verb)]
    return tuple(dict.fromkeys(phrases))


def _words(language: str, name: str) -> list[str] | None:
    """None when there is a number that has no words here."""
    said: list[str] = []
    for word in re.findall(r"[\w']+", re.sub("[’ʼ`]", "'", name.lower())):
        number = spoken_number(language, int(word)) if word.isdecimal() else word
        if number is None:
            return None
        said.append(number)
    if len(said) > 1 and is_currency(said[1]):
        said[0] = _HRYVNIA_IS_SHE.get(said[0], said[0])
    return said or None


def _shorter(language: str, words: list[str]) -> list[list[str]]:
    """«Картка» for «банківська картка», «сто» for «сто гривень»: what ``SpokenNames`` takes for the whole name."""
    if len(words) < 2 or any(word in _PREPOSITIONS or word in MINE for word in words):
        return []
    if is_number(language, words[0]):
        return [words[:1]] if len(words) == 2 and is_currency(words[1]) else []
    return [] if is_number(language, words[-1]) else [words[-1:]]


def _forms(language: str, words: list[str], verb: str) -> list[str]:
    """Only what agrees in gender and case: noise sounds like «де моя окуляри» as often as like a command."""
    asked_for = words if language != "uk" or verb == _WHERE else _accusative(words)
    name = " ".join(asked_for)
    if any(word in MINE for word in words) or is_number(language, words[0]):
        return [name]
    return [name, *(f"{my} {name}" for my in _my(language, words[0], verb))]


def _my(language: str, noun: str, verb: str) -> tuple[str, ...]:
    if language != "uk":
        return ("my",)
    hers = "моя" if verb == _WHERE else "мою"
    match noun[-1]:
        case "і" | "и" | "ї":
            return ("мої",)
        case "а" | "я":
            return (hers,)
        case "о" | "е" | "є":
            return ("моє",)
        case "ь":  # «гаманець» or «сіль»
            return ("мій", hers)
    return ("мій",)


def _accusative(words: list[str]) -> list[str]:
    """«Синя сумка для ноутбука» → «синю сумку для ноутбука». Other things keep their form when they are asked for."""
    changed = list(words)
    for place, word in enumerate(words):
        if word[-1] not in "ая" or word in _PREPOSITIONS:
            break
        changed[place] = word[:-1] + ("у" if word[-1] == "а" else "ю")
    return changed
