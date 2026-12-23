"""What the runtime needs from the outside world; adapters live in ``adapters/``."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol

import numpy as np


@dataclass(frozen=True)
class Detection:
    label: str
    confidence: float
    #: Horizontal centre of the object in the picture, 0 = left edge, 1 = right edge.
    x: float
    #: Distance in metres from the stereo camera, or None when unknown.
    distance_m: float | None
    #: The object's part of the picture (RGB), used to tell the user's own item from others of its class.
    crop: np.ndarray | None = field(default=None, compare=False, repr=False)
    #: The user's own name for it ("мої ключі") once it matched a personal item.
    name: str | None = None
    #: So close to the photos that few other things would be. Says nothing about ``confidence``, which is that of the kind.
    surely_own: bool = False


class CameraUnavailableError(Exception):
    """There is no fresh picture. Silence or "I see nothing" would be a dangerous answer."""

    def __init__(self, phrase: str) -> None:
        super().__init__(phrase)
        #: Key of the sentence that explains it (speech_text.TEXTS).
        self.phrase = phrase


class MicrophoneUnavailableError(Exception):
    """The microphone is unplugged or gives no sound."""


class Camera(Protocol):
    def latest(self) -> list[Detection]:
        """What the detector sees right now; raises CameraUnavailableError without a fresh picture."""
        ...

    def close(self) -> None:
        """Lets go of the device, so that another camera object can use it."""
        ...


class Embedder(Protocol):
    def __call__(self, image: np.ndarray) -> np.ndarray:
        """An RGB picture as a unit-length vector; similar things give vectors with a high dot product."""
        ...


class ItemFinder(Protocol):
    def __call__(self, image: np.ndarray, class_key: str) -> np.ndarray | None:
        """The part of an RGB picture with an object of this class, or None when it is not seen there."""
        ...


class Speaker(Protocol):
    def say(self, text: str) -> None: ...

    def stop(self) -> None: ...

    def speaking(self) -> bool:
        """The last sentence has not been heard to the end; saying something now would cut it short."""
        ...

    def configure(self, volume: int, rate: float) -> None: ...


class Listener(Protocol):
    def listen_once(self) -> str:
        """Records one phrase (push-to-talk) and returns its transcript; raises MicrophoneUnavailableError without a sound."""
        ...

    def hears(self) -> bool:
        """The microphone gives sound at this moment; even a quiet room is never digital silence."""
        ...
