"""What the runtime needs from the outside world; adapters live in ``adapters/``."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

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
    #: Which personal item that is: two may have the same name.
    own_id: str | None = field(default=None, compare=False)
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

    def picture(self) -> np.ndarray:
        """A fresh RGB picture, as sharp as the camera can; raises CameraUnavailableError without one. May take a second."""
        ...

    def close(self) -> None:
        """Lets go of the device, so that another camera object can use it."""
        ...


class Matcher(Protocol):
    """Tells how much two pictures show the same thing. What it remembers of a picture is its own business."""

    #: From here the thing is taken for the own one, and from ``sure_threshold`` said without "looks like".
    #: The numbers belong to the matcher: another one has another scale (README.md, "Personal items").
    threshold: float
    sure_threshold: float
    #: Photos of one thing that are less alike than this leave out sides of it. 0: this matcher cannot tell.
    varied: float

    def look(self, image: np.ndarray) -> Any:
        """What there is to compare on an RGB picture."""
        ...

    def compare(self, look: Any, reference: Any) -> float:
        """1 for the same picture, less for less alike ones."""
        ...


class ItemFinder(Protocol):
    def __call__(self, image: np.ndarray, class_key: str) -> np.ndarray | None:
        """The part of an RGB picture with an object of this class, or None when it is not seen there."""
        ...


@dataclass(frozen=True)
class Word:
    text: str
    #: 0..1
    confidence: float


@dataclass(frozen=True)
class PageText:
    """The text of a picture, row by row in the order a person reads it."""

    rows: tuple[tuple[Word, ...], ...]
    #: Edges of the picture where the text goes on: "left", "right", "above", "below".
    cut: tuple[str, ...] = ()
    #: Lines that are there but gave no word at all.
    unread: int = 0


class TextReader(Protocol):
    def __call__(self, picture: np.ndarray) -> PageText: ...


@dataclass(frozen=True)
class Banknote:
    value: int
    #: Horizontal centre in the picture, 0 = left edge, 1 = right edge.
    x: float
    #: False for paper notes that shops do not take any more.
    accepted: bool = True


class BanknoteReader(Protocol):
    def __call__(self, picture: np.ndarray) -> list[Banknote]:
        """Hryvnia notes from left to right."""
        ...


class Speaker(Protocol):
    def say(self, text: str) -> None: ...

    def prepare(self, text: str) -> Callable[[], None]:
        """Does what takes long and gives back what starts the speech. Meanwhile ``say`` and the rest still work."""
        ...

    def stop(self) -> None: ...

    def speaking(self) -> bool:
        """The last sentence has not been heard to the end; saying something now would cut it short."""
        ...

    def configure(self, volume: int, rate: float) -> None: ...


class Listener(Protocol):
    def listen_once(self, expected: tuple[str, ...]) -> str:
        """Records one phrase (push-to-talk) and returns its transcript, of the ``expected`` phrases if the
        recogniser can listen for them only. Raises MicrophoneUnavailableError without a sound."""
        ...

    def hears(self) -> bool:
        """The microphone gives sound at this moment; even a quiet room is never digital silence."""
        ...
