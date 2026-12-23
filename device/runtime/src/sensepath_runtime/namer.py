"""Says what is in the places that the detector has found.

The detector alone is good at finding that something is there and poor at saying what, most of all for kinds with few
photos. So it only proposes places, and the model that the package has for own things (DINOv2) describes each. The
detector's file brings a small table, the head, that turns such a description into one of its kinds or into "nothing of
ours". Measurements: README.md of ml-worker, "The model that names".
"""

from __future__ import annotations

import base64
import json
import threading
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace

import numpy as np
from PIL import Image

from .patches import attention
from .ports import Camera, Detection, ItemFinder
from .yolox import LOWEST_THRESHOLD


@dataclass(frozen=True)
class Head:
    """A linear classifier; its last column is "nothing of ours"."""

    labels: tuple[str, ...]
    weights: np.ndarray
    bias: np.ndarray
    #: How much the detector's doubt that there is anything at all counts.
    objectness_power: float

    #: The key in the metadata of ``detector.onnx``.
    KEY = "sensepath.head"

    def to_json(self) -> str:
        pack = lambda values: base64.b64encode(values.astype("<f4").tobytes()).decode()  # noqa: E731
        return json.dumps(
            {
                "labels": self.labels,
                "weights": pack(self.weights),
                "bias": pack(self.bias),
                "objectnessPower": self.objectness_power,
            }
        )

    @classmethod
    def from_json(cls, text: str, labels: tuple[str, ...]) -> Head:
        data = json.loads(text)
        if tuple(data["labels"]) != labels:
            raise ValueError("the head was made for other classes")
        read = lambda name: np.frombuffer(base64.b64decode(data[name]), dtype="<f4")  # noqa: E731
        return cls(labels, read("weights").reshape(-1, len(labels) + 1), read("bias"), float(data["objectnessPower"]))


class Namer:
    def __init__(self, run: Callable[[np.ndarray], np.ndarray], input_size: int, head: Head) -> None:
        self._run = run
        self._size = input_size
        self._head = head

    def __call__(self, places: Sequence[Detection]) -> list[Detection]:
        """The places with something of ours, named; ``confidence`` of a place is how sure the detector is of it."""
        places = [place for place in places if place.crop is not None]
        if not places:
            return []
        chances = self._chances(np.stack([self._square(place.crop) for place in places]))
        named = []
        for place, chance in zip(places, chances, strict=True):
            kind = int(chance[:-1].argmax())
            certainty = float(chance[kind] * place.confidence**self._head.objectness_power)
            if certainty >= LOWEST_THRESHOLD:
                named.append(replace(place, label=self._head.labels[kind], confidence=certainty))
        return named

    def _square(self, crop: np.ndarray) -> np.ndarray:
        square = Image.fromarray(crop).resize((self._size, self._size), Image.Resampling.BICUBIC)
        return np.asarray(square, dtype=np.float32).transpose(2, 0, 1)

    def _chances(self, pictures: np.ndarray) -> np.ndarray:
        looks = np.stack([attention(patches) @ patches for patches in self._run(pictures)])
        looks /= np.linalg.norm(looks, axis=1, keepdims=True)
        scores = looks @ self._head.weights + self._head.bias
        scores = np.exp(scores - scores.max(1, keepdims=True))
        return scores / scores.sum(1, keepdims=True)


class NamingCamera:
    """A camera whose detector only proposes places. They are named when somebody asks, not for every picture."""

    def __init__(self, camera: Camera, namer: Namer) -> None:
        self._camera = camera
        self._namer = namer
        self._lock = threading.Lock()
        self._places: list[Detection] = []
        self._named: list[Detection] = []

    def latest(self) -> list[Detection]:
        places = self._camera.latest()
        with self._lock:
            if len(places) != len(self._places) or any(a is not b for a, b in zip(places, self._places, strict=True)):
                self._places, self._named = places, self._namer(places)
            return list(self._named)

    def picture(self) -> np.ndarray:
        return self._camera.picture()

    def close(self) -> None:
        self._camera.close()


def naming_finder(look: Callable[[np.ndarray], list[Detection]], namer: Namer) -> ItemFinder:
    """Finds the person's own thing on its photo the way the camera will find it."""

    def find(image: np.ndarray, class_key: str) -> np.ndarray | None:
        same_kind = [thing for thing in namer(look(image)) if thing.label == class_key]
        return max(same_kind, key=lambda thing: thing.confidence).crop if same_kind else None

    return find
