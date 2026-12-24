"""Finds the class a person asks for, however they say it: «знайди сумку», «де мої ключі», «знайди сто гривень».

Speech recognition writes numbers as words and Ukrainian nouns change their endings, so names are compared
by numbers and stems, not letter by letter. The stemmer is rough on purpose: it only has to bring forms of
the same short name together.
"""

from __future__ import annotations

import re
from collections.abc import Hashable, Mapping

_NUMBERS: dict[str, dict[str, int]] = {
    "uk": {
        **dict.fromkeys(("один", "одна", "одну", "одне"), 1),
        **dict.fromkeys(("два", "дві"), 2),
        **{"три": 3, "чотири": 4, "пять": 5, "шість": 6, "сім": 7, "вісім": 8, "девять": 9, "десять": 10},
        **{"двадцять": 20, "пятдесят": 50, "двісті": 200, "пятсот": 500},
        **dict.fromkeys(("сто", "сотня", "сотню"), 100),
        **dict.fromkeys(("тисяча", "тисячу", "тисячі"), 1000),
    },
    "en": {
        **{"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10},
        **{"twenty": 20, "fifty": 50, "hundred": 100, "thousand": 1000},
    },
}
#: Names are compared without the apostrophe, but a recogniser knows these words only with it.
_WITH_APOSTROPHE = {"пять": "п'ять", "девять": "дев'ять", "пятдесят": "п'ятдесят", "пятсот": "п'ятсот"}
#: What there can be several of: «дві тисячі», "three hundred".
_SEVERAL = (("uk", 1000), ("en", 100), ("en", 1000))
#: «сто» is enough for «100 гривень».
_CURRENCY = ("грив", "hryvn")
MINE = ("мій", "моя", "моє", "мої", "мою", "мого", "моєї", "моїх", "my")
#: All forms of "my" are this one word.
_OWN = "my"
_UK_ENDINGS = (
    *("ями", "ами", "ими", "ові", "еві", "ого", "ому"),
    *("ої", "ою", "ею", "єю", "ів", "їв", "ей", "ах", "ях", "ам", "ям", "ом", "ем", "ий", "ій", "их"),
    *("а", "я", "у", "ю", "і", "ї", "и", "е", "є", "о"),
)
_SHORTEST_STEM = 3


def spoken_number(language: str, number: int) -> str | None:
    """«525» → «п'ятсот двадцять п'ять»; None for a number that ``SpokenNames`` would not understand either."""
    words = {value: word for word, value in reversed(_NUMBERS.get(language, {}).items())}
    if number in words:
        return _WITH_APOSTROPHE.get(words[number], words[number])
    for value in sorted(words, reverse=True):
        many, rest = divmod(number, value)
        if not many or (many > 1 and (language, value) not in _SEVERAL):
            continue
        first = spoken_number(language, value) if many == 1 else _several(language, many, value)
        # "Thousand two hundred" is multiplied, not added, by ``SpokenNames``.
        after = "" if not rest else None if language == "en" and rest >= 100 else spoken_number(language, rest)
        return None if first is None or after is None else f"{first} {after}".strip()
    return None


def _several(language: str, many: int, value: int) -> str | None:
    if language == "uk":
        return {2: "дві тисячі", 3: "три тисячі", 4: "чотири тисячі"}.get(many)
    return f"{spoken_number(language, many)} {spoken_number(language, value)}" if many < 10 else None


def is_number(language: str, word: str) -> bool:
    return word.split()[0].replace("'", "") in _NUMBERS.get(language, {})


def is_currency(word: str) -> bool:
    return word.startswith(_CURRENCY)


class SpokenNames[T: Hashable]:
    def __init__(self, language: str, names: Mapping[T, str]) -> None:
        """``names``: what can be looked for -> the name the device says."""
        self._language = language
        self._names = {label: self._name_words(name) for label, name in names.items()}

    def find(self, speech: str) -> T | None:
        """The thing with the best match: the whole name first (the longer the better), then only its noun."""
        said = set(self._words(speech))
        scores = {label: score for label, words in self._names.items() if (score := _score(words, said))}
        return max(scores, key=lambda label: scores[label]) if scores else None

    def asks_for_own(self, speech: str, found: T) -> bool:
        """«Знайди мої ключі», while the thing that was found is called just «ключі»."""
        return _OWN in self._words(speech) and _OWN not in self._names[found]

    def _name_words(self, name: str) -> list[str]:
        words = self._words(name)
        if any(w.isdigit() for w in words):
            words = [w for w in words if not is_currency(w)]
        return words

    def _words(self, text: str) -> list[str]:
        words: list[str] = []
        for word in re.findall(r"\w+", re.sub(r"['’ʼ`]", "", text.lower())):
            number = _NUMBERS.get(self._language, {}).get(word)
            if number is None:
                words.append(_OWN if word in MINE else self._stem(word))
            elif number >= 100 and words and words[-1].isdigit() and int(words[-1]) < 10:
                words[-1] = str(int(words[-1]) * number)  # "five hundred"
            elif words and words[-1].isdigit() and int(words[-1]) > number:
                words[-1] = str(int(words[-1]) + number)  # «двадцять п'ять» is neither 20 nor 5
            else:
                words.append(str(number))
        return words

    def _stem(self, word: str) -> str:
        if word.isdigit():
            return word
        if self._language == "en":
            return word[:-1] if word.endswith("s") and not word.endswith("ss") else word
        word = word.replace("ь", "")
        if word.endswith("ец"):  # гаманець, гаманця
            return word[:-2] + "ц"
        for ending in _UK_ENDINGS:
            if word.endswith(ending) and len(word) - len(ending) >= _SHORTEST_STEM:
                return word[: -len(ending)]
        return word


def _score(name: list[str], said: set[str]) -> tuple[bool, int, int] | None:
    matched = [w for w in name if w in said]
    whole = bool(name) and len(matched) == len(name)
    if not whole:
        # «картку» for «банківська картка». The noun comes last, and a number must never be guessed.
        noun_only = bool(matched) and name[-1] in said and not any(w.isdigit() for w in name)
        if not noun_only:
            return None
    return whole, len(matched), sum(not w.isdigit() for w in matched)
