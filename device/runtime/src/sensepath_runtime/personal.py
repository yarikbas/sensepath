"""Telling the user's own item ("мої ключі") apart from any other item of the same class.

The detector only says "keys". For each personal item the package carries a few reference photos;
a found object's crop is compared with them by a ``Matcher``. The closest item above the threshold gives its name;
one item names at most one object in a frame.

A picture that is easy to find likenesses for (dark, blurred, plain) is like everything. So the package also brings
pictures of other people's things of the kind ("strangers"): how much the found thing is like them counts against it.

One picture may be blurred or badly lit, so the last few pictures of the same thing are judged together (``tracks.py``).

What the person has called not theirs (``not_mine.py``) is not taken for that own thing again.

The package brings a small model for that (``adapters/patch_matcher.py``). Without it the colours are compared:
no model is needed, and it is good enough to tell a red key fob from a blue one.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

import numpy as np

from .not_mine import KEPT, NotMine
from .package import StrangersList
from .ports import Detection, ItemFinder, Matcher
from .tracks import Tracks
from .yolox import Box


class ColorHistogramMatcher:
    """A joint RGB histogram (``bins``³ cells), lightly smoothed, square-rooted and L2-normalised (Hellinger form)."""

    threshold = 0.75
    sure_threshold = 0.94
    varied = 0.0

    def __init__(self, bins: int = 8) -> None:
        self._bins = bins

    def look(self, image: np.ndarray) -> np.ndarray:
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

    def compare(self, look: np.ndarray, reference: np.ndarray) -> float:
        return float(look @ reference)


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


def _looks(
    photos: Iterable[np.ndarray], class_key: str, matcher: Matcher, find_item: ItemFinder | None
) -> tuple[tuple[Any, ...], bool]:
    """One look per photo, and whether they are of the item itself.

    The photos are large, so they are read one by one and not kept."""
    items, whole = [], []
    for photo in photos:
        item = find_item(photo, class_key) if find_item else None
        if item is not None:
            items.append(matcher.look(item))
        elif not items:
            whole.append(matcher.look(photo))
    # A photo without a found item is mostly background; it only helps when there is nothing better.
    return tuple(items or whole), bool(items) or find_item is None


@dataclass(frozen=True)
class PersonalItem:
    item_id: str
    name: str
    class_key: str
    #: What the matcher remembers of each reference photo.
    looks: tuple[Any, ...]
    #: False when the item was found on none of its photos: the looks are of whole photos then.
    seen: bool = True


#: The part of the likeness to strangers that is taken off, and how many of the most alike ones make it up.
#: Measured together with the limits in the package, see the README of the packager.
_STRANGERS_PART = 0.5
_NEAREST = 3
#: Two own things of a kind this close to each other are not told apart for sure.
_LEAD = 0.05
#: With so many photos of the item one more adds next to nothing, see the README.
_ENOUGH = 6


@dataclass(frozen=True)
class Strangers:
    looks: dict[str, tuple[Any, ...]]
    threshold: float
    sure_threshold: float

    @classmethod
    def load(cls, listed: StrangersList, matcher: Matcher) -> Strangers:
        looks: dict[str, tuple[Any, ...]] = {}
        for entry in json.loads(listed.path.read_text(encoding="utf-8")):
            look = matcher.look(read_image(listed.path.parent / entry["photo"]))
            looks[entry["classKey"]] = (*looks.get(entry["classKey"], ()), look)
        return cls(looks, listed.threshold, listed.sure_threshold)


@dataclass(frozen=True)
class _Judge:
    """How a found thing is judged: what is taken off its likeness to the own one, and the limits for the rest."""

    handicap: float
    threshold: float
    sure_threshold: float


class PersonalItems:
    def __init__(
        self,
        items: list[PersonalItem],
        matcher: Matcher | None,
        strangers: Strangers | None = None,
        not_mine: NotMine | None = None,
    ) -> None:
        self.items = items
        self._matcher = matcher
        self._strangers = strangers
        self._tracks = Tracks(matcher) if matcher else None
        self._not_mine = not_mine
        #: What the person has called not theirs, by own item.
        self._refused: dict[str, list[Any]] = {}
        if not_mine and matcher:
            self._refused = {item.item_id: [matcher.look(crop) for crop in not_mine.of(item.item_id)] for item in items}
        self._last_refusal: tuple[str, Path | None] | None = None

    @classmethod
    def empty(cls) -> PersonalItems:
        return cls([], None)

    @classmethod
    def load(
        cls,
        personal_json: Path | None,
        matcher: Matcher,
        find_item: ItemFinder | None = None,
        strangers: Strangers | None = None,
        not_mine: NotMine | None = None,
    ) -> PersonalItems:
        """``find_item`` cuts the item out of its photos, so that it is compared and not the table under it."""
        if personal_json is None or not personal_json.exists():
            return cls([], matcher)
        folder = personal_json.parent
        items = []
        for entry in json.loads(personal_json.read_text(encoding="utf-8")):
            photos = (read_image(folder / photo) for photo in entry.get("photos", []))
            looks, seen = _looks(photos, entry["classKey"], matcher, find_item)
            if looks:
                items.append(PersonalItem(entry["id"], entry["name"], entry["classKey"], looks, seen))
        return cls(items, matcher, strangers, not_mine)

    def photos_needed(self) -> list[tuple[PersonalItem, str]]:
        """The items that better photos would help, and what is wrong: ``notOnPhotos`` or ``moreSides`` (names of phrases)."""
        needed = []
        for item in self.items:
            if not item.seen:
                needed.append((item, "notOnPhotos"))
            elif self._matcher and len(item.looks) < _ENOUGH and self._kinship(self._matcher, item) < self._matcher.varied:
                needed.append((item, "moreSides"))
        return needed

    @staticmethod
    def _kinship(matcher: Matcher, item: PersonalItem) -> float:
        """How alike each photo is to its nearest other one, on the mean. Low: there are sides between them nobody has shown."""
        nearest = [
            max((matcher.compare(look, other) for other in item.looks if other is not look), default=0.0) for look in item.looks
        ]
        return sum(nearest) / len(nearest)

    def refuse(self, thing: Detection) -> bool:
        """The person says that ``thing``, named by ``identify``, is not theirs."""
        item_id = thing.own_id
        if item_id is None or thing.crop is None or self._not_mine is None or self._matcher is None:
            return False
        self._last_refusal = item_id, self._not_mine.add(item_id, thing.crop)
        self._refused[item_id] = [*self._refused.get(item_id, []), self._matcher.look(thing.crop)][-KEPT:]
        self._tracks = Tracks(self._matcher)  # its pictures before were judged without knowing that
        return True

    def take_back(self) -> bool:
        """The last refusal was a mistake. Only the last one can be taken back, and once."""
        if self._last_refusal is None or self._matcher is None:
            return False
        item_id, file = self._last_refusal
        if file:
            file.unlink(missing_ok=True)
        self._refused[item_id].pop()
        self._last_refusal = None
        self._tracks = Tracks(self._matcher)
        return True

    def identify(self, found: list[Detection], now: float | None = None) -> list[Detection]:
        """Returns the detections with ``name`` set on the best match of each personal item.

        With ``now`` (seconds) the pictures of the last moments count, too; without it only this one does."""
        if not self.items or self._matcher is None or self._tracks is None:
            return found
        kinds = {item.class_key for item in self.items}
        looks = {
            i: self._matcher.look(detection.crop)
            for i, detection in enumerate(found)
            if detection.label in kinds and detection.crop is not None and detection.crop.size
        }
        judges = {i: self._judge(self._matcher, look, found[i].label) for i, look in looks.items()}
        scores = {
            i: {
                item.item_id: self._likeness(self._matcher, look, item) - judges[i].handicap
                for item in self.items
                if item.class_key == found[i].label
            }
            for i, look in looks.items()
        }
        if now is not None:
            scores = self._tracks.follow({i: found[i] for i in looks}, looks, scores, now)

        # The best pair first; then neither the item nor the object is free for another one.
        pairs = sorted(((score, i, item_id) for i, own in scores.items() for item_id, score in own.items()), reverse=True)
        names = {item.item_id: item.name for item in self.items}
        named: dict[int, Detection] = {}
        for score, i, item_id in pairs:
            if score < judges[i].threshold or i in named or item_id not in names:
                continue
            lead = score - max((other for key, other in scores[i].items() if key != item_id), default=-1.0)
            sure = score >= judges[i].sure_threshold and lead >= _LEAD
            named[i] = replace(found[i], name=names.pop(item_id), own_id=item_id, surely_own=sure)
        return [named.get(i, detection) for i, detection in enumerate(found)]

    def _likeness(self, matcher: Matcher, look: Any, item: PersonalItem) -> float:
        own = max(matcher.compare(look, other) for other in item.looks)
        refused = max((matcher.compare(look, other) for other in self._refused.get(item.item_id, ())), default=-1.0)
        return own if own > refused else -1.0

    def _judge(self, matcher: Matcher, look: Any, kind: str) -> _Judge:
        others = self._strangers.looks.get(kind, ()) if self._strangers else ()
        if self._strangers is None or not others:
            return _Judge(0.0, matcher.threshold, matcher.sure_threshold)
        nearest = sorted((matcher.compare(look, other) for other in others), reverse=True)[:_NEAREST]
        handicap = _STRANGERS_PART * sum(nearest) / len(nearest)
        return _Judge(handicap, self._strangers.threshold, self._strangers.sure_threshold)
