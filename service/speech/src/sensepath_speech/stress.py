"""Where the stress is in a word we have not marked ourselves."""

import re
from functools import cache

from ukrainian_word_stress import Disambiguation, OnAmbiguity, Stressifier

VOWEL = re.compile("[аеиіоуяюєї]")


@cache
def _dictionary() -> Stressifier:
    return Stressifier("+", OnAmbiguity.First, Disambiguation.Dictionary)


def with_stress(word: str) -> str:
    """The word with "+" after its stressed vowel: from a dictionary, or else a guess."""
    vowels = [vowel.end() for vowel in VOWEL.finditer(word)]
    if len(vowels) < 2:
        return word
    known = _dictionary()(word)
    if "+" in known:
        # Some words may be said in two ways; the dictionary marks both, and the last one is right more often.
        start, end = known.rsplit("+", 1)
        return start.replace("+", "") + "+" + end
    # The syllable before the last, except in a request: "натисні+ть".
    at = vowels[-1] if word.endswith(("іть", "іться")) and word[vowels[-1] - 1] == "і" else vowels[-2]
    return word[:at] + "+" + word[at:]
