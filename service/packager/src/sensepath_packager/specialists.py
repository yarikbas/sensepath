"""Small models that look at what the detector has found and say more about it than its kind.

They are the same for everybody, so they come with the packager and not from the storage. A package takes only those
it has work for.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_PIECE = 1 << 20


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

    @property
    def packed_path(self) -> str:
        return f"specialists/{self.path.name}"

    def read(self) -> Iterator[bytes]:
        with self.path.open("rb") as file:
            while piece := file.read(_PIECE):
                yield piece

    def describe(self) -> dict[str, Any]:
        return {
            "task": self.task,
            "model": self.packed_path,
            "inputSize": self.input_size,
            "threshold": self.threshold,
            "sureThreshold": self.sure_threshold,
        }


OWN_THINGS = Specialist(
    "own-things", Path(__file__).parent / "models" / "own-things.onnx", input_size=224, threshold=0.68, sure_threshold=0.76
)
