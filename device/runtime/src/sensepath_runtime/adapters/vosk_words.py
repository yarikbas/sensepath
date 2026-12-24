"""A closed list of phrases for a small Vosk model.

Vosk narrows a model to a list with ``KaldiRecognizer(model, rate, phrases)`` and looks the numbers of the words up in
``graph/words.txt``. In ``vosk-model-small-uk-v3-nano`` the input side of the graph numbers the words in another way, so
the list ends up holding other words and no command is ever heard. ``graph/Gr.fst`` has both numbers on every arc. So a
word is handed over as the one that stands in ``words.txt`` under the number the graph takes, and translated back after.
"""

from __future__ import annotations

import logging
import struct
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)

_MAGIC = 2125659606
_ARC = np.dtype([("input", "<i4"), ("output", "<i4"), ("weight", "<f4"), ("next", "<i4")])
_CONST_STATE = 20
_VECTOR_STATE = 12
_ALIGNED = 4  # the flag of a file whose parts start at multiples of 16


@dataclass(frozen=True)
class ClosedList:
    #: As the model has to be told.
    phrases: list[str]
    _meant: dict[str, str]

    @classmethod
    def of(cls, model: Path, wanted: Sequence[str]) -> ClosedList | None:
        """Without phrases that have a word the model does not know. None when the model can only listen to everything."""
        graph = model / "graph"
        try:
            numbers = _numbers(graph / "words.txt")
            words = {number: word for word, number in numbers.items()}
            needed = {word for phrase in wanted for word in phrase.split() if word in numbers}
            inputs = _inputs(graph / "Gr.fst", [numbers[word] for word in needed])
        except (OSError, ValueError, struct.error) as error:
            log.warning("the speech model cannot be narrowed to the commands: %s", error)
            return None
        told = {word: words[given] for word in needed if (given := inputs.get(numbers[word])) in words}
        known = [phrase for phrase in wanted if all(word in told for word in phrase.split())]
        if not known:
            return None
        if missing := sorted({word for phrase in wanted for word in phrase.split()} - told.keys()):
            log.info("words the speech model does not know: %s", ", ".join(missing))
        meant = {" ".join(told[word] for word in phrase.split()): phrase for phrase in known}
        return cls(list(meant), meant)

    def heard(self, text: str) -> str:
        """The phrase that was meant, or nothing when it was not one from beginning to end: a model that knows only the
        list builds pieces of it out of any noise."""
        return self._meant.get(text, "")


def _numbers(words: Path) -> dict[str, int]:
    rows = (line.split() for line in words.read_text(encoding="utf-8").splitlines())
    return {row[0]: int(row[1]) for row in rows if len(row) == 2}


def _inputs(graph: Path, outputs: list[int]) -> dict[int, int]:
    """Output number of a word -> its input number, from the arcs of an OpenFst file."""
    arcs = _arcs(graph.read_bytes())
    arcs = arcs[np.isin(arcs["output"], outputs)]
    return dict(zip(arcs["output"].tolist(), arcs["input"].tolist(), strict=True))


def _arcs(file: bytes) -> np.ndarray:
    place = 0

    def read(form: str) -> tuple[int, ...]:
        nonlocal place
        values = struct.unpack_from("<" + form, file, place)
        place += struct.calcsize("<" + form)
        return values

    def text() -> str:
        nonlocal place
        (length,) = read("i")
        place += length
        return file[place - length : place].decode("ascii", "replace")

    if read("i") != (_MAGIC,):
        raise ValueError("Gr.fst is not an OpenFst file")
    kind, arc = text(), text()
    _, flags, _, _, states, count = read("iiQqqq")
    if arc != "standard" or kind not in ("const", "vector"):
        raise ValueError(f"Gr.fst is of an unknown kind, {kind} with {arc} arcs")
    if kind == "const":
        step = 16 if flags & _ALIGNED else 1
        first = _up(_up(place, step) + states * _CONST_STATE, step)
        return np.frombuffer(file, _ARC, count, first)
    parts = []
    for _ in range(states):
        _, here = struct.unpack_from("<fq", file, place)
        parts.append(np.frombuffer(file, _ARC, here, place + _VECTOR_STATE))
        place += _VECTOR_STATE + here * _ARC.itemsize
    return np.concatenate(parts)


def _up(place: int, step: int) -> int:
    return -(-place // step) * step
