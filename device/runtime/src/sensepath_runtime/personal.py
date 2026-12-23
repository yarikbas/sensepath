"""Telling the user's own item ("мої ключі") apart from any other item of the same class.

The detector only says "keys". For each personal item the package carries a few reference photos;
a found object's crop is turned into a vector and compared with the photos' vectors (cosine similarity).
The closest item above the threshold gives its name; one item names at most one object in a frame.

The default embedder is a colour histogram: no extra model to ship, works on a CPU, and is good enough
to tell a red key fob from a blue one. A learned embedder (a small CNN) can replace it through the
``Embedder`` port without touching the matching.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

from .ports import Detection, Embedder, ItemFinder
from .yolox import Box

DEFAULT_THRESHOLD = 0.75
#: From here a match is said without "looks like" (README.md, "Personal items"). Both numbers belong to the embedder.
SURE_THRESHOLD = 0.94


class ColorHistogramEmbedder:
    """A joint RGB histogram (``bins``³ cells), lightly smoothed, square-rooted and L2-normalised (Hellinger form)."""

    def __init__(self, bins: int = 8) -> None:
        self._bins = bins

    def __call__(self, image: np.ndarray) -> np.ndarray:
        pixels = np.asarray(image, dtype=np.uint8).reshape(-1, 3).astype(np.int64)
        cells = (pixels * self._bins) // 256
        index = (cells[:, 0] * self._bins + cells[:, 1]) * self._bins + cells[:, 2]
        histogram = np.bincount(index, minlength=self._bins**3).astype(np.float64).reshape((self._bins,) * 3)
        # Spread each count to the neighbouring cells, so a colour near a cell edge (or under slightly
        # different light) still lands close to the same colour on the other side of the edge.
        for axis in range(3):
            histogram = 0.5 * histogram + 0.25 * (_shift(histogram, 1, axis) + _shift(histogram, -1, axis))
        vector = np.sqrt(histogram.ravel() / max(1, pixels.shape[0]))
        norm = np.linalg.norm(vector)
        return vector / norm if norm else vector


def _shift(values: np.ndarray, step: int, axis: int) -> np.ndarray:
    """Moves values one cell along an axis without wrapping around (black is not next to white)."""
    out = np.zeros_like(values)
    source = [slice(None)] * values.ndim
    target = [slice(None)] * values.ndim
    source[axis], target[axis] = (slice(None, -1), slice(1, None)) if step > 0 else (slice(1, None), slice(None, -1))
    out[tuple(target)] = values[tuple(source)]
    return out


def cut(image: np.ndarray, box: Box) -> np.ndarray | None:
    """The box's part of a picture; None for an empty box."""
    height, width = image.shape[:2]
    x0, y0 = max(0, int(box[0])), max(0, int(box[1]))
    x1, y1 = min(width, int(box[2])), min(height, int(box[3]))
    if x1 <= x0 or y1 <= y0:
        return None
    return np.ascontiguousarray(image[y0:y1, x0:x1])


def crop_rgb(frame_bgr: np.ndarray, box: Box) -> np.ndarray | None:
    """The box's part of a camera frame (OpenCV/depthai frames are BGR), as RGB; None for an empty box."""
    return cut(frame_bgr[..., ::-1], box)


def read_image(path: Path) -> np.ndarray:
    from PIL import Image

    with Image.open(path) as image:
        return np.asarray(image.convert("RGB"))


def _vectors(
    photos: Iterable[np.ndarray], class_key: str, embedder: Embedder, find_item: ItemFinder | None
) -> tuple[np.ndarray, ...]:
    """One vector per photo. The photos are large, so they are read one by one and not kept."""
    items, whole = [], []
    for photo in photos:
        item = find_item(photo, class_key) if find_item else None
        if item is not None:
            items.append(embedder(item))
        elif not items:
            whole.append(embedder(photo))
    # A photo without a found item is mostly background; it only helps when there is nothing better.
    return tuple(items or whole)


@dataclass(frozen=True)
class PersonalItem:
    item_id: str
    name: str
    class_key: str
    vectors: tuple[np.ndarray, ...]


class PersonalItems:
    def __init__(
        self,
        items: list[PersonalItem],
        embedder: Embedder | None,
        threshold: float = DEFAULT_THRESHOLD,
        sure_threshold: float = SURE_THRESHOLD,
    ) -> None:
        self.items = items
        self._embedder = embedder
        self._threshold = threshold
        self._sure_threshold = sure_threshold

    @classmethod
    def empty(cls) -> PersonalItems:
        return cls([], None)

    @classmethod
    def load(
        cls,
        personal_json: Path | None,
        embedder: Embedder,
        find_item: ItemFinder | None = None,
        threshold: float = DEFAULT_THRESHOLD,
    ) -> PersonalItems:
        """``find_item`` cuts the item out of its photos, so that it is compared and not the table under it."""
        if personal_json is None or not personal_json.exists():
            return cls([], embedder, threshold)
        folder = personal_json.parent
        items = []
        for entry in json.loads(personal_json.read_text(encoding="utf-8")):
            vectors = _vectors(
                (read_image(folder / photo) for photo in entry.get("photos", [])), entry["classKey"], embedder, find_item
            )
            if vectors:
                items.append(PersonalItem(entry["id"], entry["name"], entry["classKey"], vectors))
        return cls(items, embedder, threshold)

    def identify(self, found: list[Detection]) -> list[Detection]:
        """Returns the detections with ``name`` set on the best match of each personal item."""
        if not self.items or self._embedder is None:
            return found
        vectors: dict[int, np.ndarray] = {}
        best: dict[str, tuple[float, int]] = {}
        for i, detection in enumerate(found):
            if detection.crop is None or detection.crop.size == 0:
                continue
            for item in self.items:
                if item.class_key != detection.label:
                    continue
                vector = vectors.setdefault(i, self._embedder(detection.crop))
                score = max(float(vector @ reference) for reference in item.vectors)
                if score >= self._threshold and score > best.get(item.item_id, (-1.0, -1))[0]:
                    best[item.item_id] = (score, i)
        names: dict[int, tuple[float, str]] = {}
        for item in self.items:
            if item.item_id in best:
                score, i = best[item.item_id]
                if score > names.get(i, (-1.0, ""))[0]:
                    names[i] = (score, item.name)
        return [
            replace(d, name=names[i][1], surely_own=names[i][0] >= self._sure_threshold) if i in names else d
            for i, d in enumerate(found)
        ]
