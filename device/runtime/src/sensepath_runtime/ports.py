"""What the runtime needs from the outside world; adapters live in ``adapters/``."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Detection:
    label: str
    confidence: float
    #: Horizontal centre of the object in the picture, 0 = left edge, 1 = right edge.
    x: float
    #: Distance in metres from the stereo camera, or None when unknown.
    distance_m: float | None


class Camera(Protocol):
    def latest(self) -> list[Detection]:
        """What the detector sees right now."""
        ...


class Speaker(Protocol):
    def say(self, text: str) -> None: ...

    def stop(self) -> None: ...

    def configure(self, volume: int, rate: float) -> None: ...


class Listener(Protocol):
    def listen_once(self) -> str:
        """Records one phrase (push-to-talk) and returns its transcript."""
        ...
