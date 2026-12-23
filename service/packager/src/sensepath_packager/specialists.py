"""Small models that look at what the detector has found and say more about it than its kind.

They are the same for everybody, so they come with the packager and not from the storage. A package takes only those
it has work for.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Collection, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_PIECE = 1 << 20
_LIST = "strangers.json"
_STRANGERS = "specialists/strangers"


@dataclass(frozen=True)
class Strangers:
    """Other people's things. What looks like them as much as like the person's own thing is not taken for the own one."""

    #: ``strangers.json`` lists the pictures: the kind, the file, the author and the licence.
    folder: Path
    #: The limits for the likeness that is left when the strangers' part is taken off.
    threshold: float
    sure_threshold: float

    def of(self, kinds: Collection[str]) -> list[dict[str, str]]:
        listed = json.loads((self.folder / _LIST).read_text(encoding="utf-8"))
        return [entry for entry in listed if entry["classKey"] in kinds]

    def files(self, listed: list[dict[str, str]]) -> Iterator[tuple[str, bytes]]:
        """The list itself goes along: it names the authors, as their licence asks."""
        yield f"{_STRANGERS}/{_LIST}", json.dumps(listed, ensure_ascii=False, indent=2).encode()
        for entry in listed:
            yield f"{_STRANGERS}/{entry['photo']}", (self.folder / entry["photo"]).read_bytes()

    def describe(self) -> dict[str, Any]:
        return {"list": f"{_STRANGERS}/{_LIST}", "threshold": self.threshold, "sureThreshold": self.sure_threshold}


@dataclass(frozen=True)
class Specialist:
    #: What the device uses it for. A device that does not know the task passes it over.
    task: str
    path: Path
    #: Side of the square picture the model takes: RGB, 0-255, channels first.
    input_size: int
    #: Measured for this very file (README.md, "The model for own things").
    threshold: float
    sure_threshold: float
    strangers: Strangers | None = None

    @property
    def packed_path(self) -> str:
        return f"specialists/{self.path.name}"

    def read(self) -> Iterator[bytes]:
        with self.path.open("rb") as file:
            while piece := file.read(_PIECE):
                yield piece

    def digest(self) -> str:
        """What a detector's head names this file by."""
        with self.path.open("rb") as file:
            return hashlib.file_digest(file, "sha256").hexdigest()

    def describe_naming(self) -> dict[str, Any]:
        """The same file also says what the detector's places are, when the detector brings a head for it."""
        return {"task": "name", "model": self.packed_path, "inputSize": self.input_size}

    def describe(self) -> dict[str, Any]:
        return {
            "task": self.task,
            "model": self.packed_path,
            "inputSize": self.input_size,
            "threshold": self.threshold,
            "sureThreshold": self.sure_threshold,
        }


_MODELS = Path(__file__).parent / "models"

OWN_THINGS = Specialist(
    "own-things",
    _MODELS / "own-things.onnx",
    input_size=224,
    threshold=0.68,
    sure_threshold=0.76,
    strangers=Strangers(_MODELS / "strangers", threshold=0.40, sure_threshold=0.46),
)
