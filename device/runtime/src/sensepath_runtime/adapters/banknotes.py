"""Recognises paper hryvnias by their print: any side, any turn, folded or partly covered.

A banknote is flat and always printed the same, so it needs no trained model. Small details of the picture (SIFT) are
compared with those of every known note, and a note counts only when many of its details lie in the picture exactly as on
paper seen at one angle. Something that merely looks alike does not pass. It says nothing about whether a note is genuine.
Measurements are in the README, "Banknotes".
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from ..ports import Banknote

#: Made by ``tools/build_banknotes.py``.
REFERENCES = Path(__file__).parent.parent / "models" / "banknotes.npz"

_LONGEST_SIDE = 1280
_DETAILS = 4000
#: A detail counts when it is this much closer to one value than to the next one.
_CLEARER = 0.8
_NEIGHBOURS = 12
#: So many details have to lie right. None of 373 pictures without hryvnias came that far (README).
_LEAST = 12
_PIXELS_OFF = 5.0
#: The best few candidates by the number of details are measured.
_CANDIDATES = 6
#: No side of a note seen from an angle is so much longer than the opposite one.
_SLANT = 3.0
_MOST_NOTES = 12
#: Descriptors are kept as whole numbers.
SCALE = 512


@dataclass(frozen=True)
class References:
    """Details of all known notes, one after the other."""

    #: Of each note.
    values: np.ndarray
    accepted: np.ndarray
    sizes: np.ndarray
    #: Of each detail: which note it is on, where, and what it looks like.
    owners: np.ndarray
    points: np.ndarray
    descriptors: np.ndarray

    @classmethod
    def load(cls, path: Path) -> References:
        with np.load(path) as saved:
            return cls(**{name: saved[name] for name in cls.__dataclass_fields__})


class BanknoteFinder:
    def __init__(self, references: References) -> None:
        import cv2

        self._known = references
        self._details = detector(_DETAILS)
        self._index = cv2.FlannBasedMatcher({"algorithm": 1, "trees": 4}, {"checks": 64})
        self._index.add([references.descriptors.astype(np.float32) / SCALE])
        self._index.train()

    @classmethod
    def open(cls) -> BanknoteFinder:
        return cls(References.load(REFERENCES))

    def __call__(self, picture: np.ndarray) -> list[Banknote]:
        """The notes in an RGB picture from left to right."""
        import cv2

        scale = min(1.0, _LONGEST_SIDE / max(picture.shape[:2]))
        small = cv2.resize(picture, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else picture
        points, descriptors = describe(small, self._details)
        found = []
        if len(points) >= _LEAST:
            pairs = self._pairs(descriptors)
            free = np.ones(len(points), dtype=bool)
            while len(found) < _MOST_NOTES and (note := self._best(points, pairs, free)):
                owner, corners, used = note
                inside = [cv2.pointPolygonTest(corners, (float(x), float(y)), False) >= 0 for x, y in points]
                free &= ~np.array(inside)
                free[used] = False
                x = float(np.clip(corners[:, 0].mean() / small.shape[1], 0, 1))
                found.append(Banknote(int(self._known.values[owner]), x, bool(self._known.accepted[owner])))
        return sorted(found, key=lambda note: note.x)

    def _pairs(self, descriptors: np.ndarray) -> dict[int, np.ndarray]:
        """Known note -> pairs (detail of the picture, detail of the note) that look alike."""
        owners, values = self._known.owners, self._known.values
        pairs: dict[int, list[tuple[int, int]]] = {}
        for i, near in enumerate(self._index.knnMatch(descriptors, k=min(_NEIGHBOURS, len(owners)))):
            value = values[owners[near[0].trainIdx]]
            # The same value has several designs that share details, so only another value makes a detail doubtful.
            other = next((m for m in near if values[owners[m.trainIdx]] != value), near[-1])
            taken = set()
            for match in near:
                owner = int(owners[match.trainIdx])
                if match.distance < _CLEARER * other.distance and values[owner] == value and owner not in taken:
                    taken.add(owner)
                    pairs.setdefault(owner, []).append((i, match.trainIdx))
        return {owner: np.array(found) for owner, found in pairs.items()}

    def _best(
        self, points: np.ndarray, pairs: dict[int, np.ndarray], free: np.ndarray
    ) -> tuple[int, np.ndarray, np.ndarray] | None:
        """The note with the most details in place: which one, its corners, and the details of the picture it explains."""
        left = {owner: found[free[found[:, 0]]] for owner, found in pairs.items()}
        best = None
        for owner in sorted(left, key=lambda owner: -len(left[owner]))[:_CANDIDATES]:
            if len(left[owner]) < (_LEAST if best is None else len(best[2]) + 1):
                break
            placed = self._place(owner, points, left[owner])
            if placed and (best is None or len(placed[1]) > len(best[2])):
                best = (owner, *placed)
        return best

    def _place(self, owner: int, points: np.ndarray, pairs: np.ndarray) -> tuple[np.ndarray, np.ndarray] | None:
        import cv2

        on_note, in_picture = self._known.points[pairs[:, 1]].astype(np.float32), points[pairs[:, 0]]
        turn, fits = cv2.findHomography(on_note, in_picture, cv2.USAC_MAGSAC, _PIXELS_OFF, maxIters=2000, confidence=0.999)
        if turn is None or fits.sum() < _LEAST:
            return None
        width, height = self._known.sizes[owner]
        flat = np.array([[(0, 0), (width, 0), (width, height), (0, height)]], np.float32)
        corners = cv2.perspectiveTransform(flat, turn)[0]
        return (corners, pairs[fits.ravel().astype(bool), 0]) if _looks_like_paper(corners) else None


def detector(details: int):  # noqa: ANN201 - a class of OpenCV
    import cv2

    return cv2.SIFT_create(nfeatures=details, contrastThreshold=0.02)


def describe(picture: np.ndarray, details) -> tuple[np.ndarray, np.ndarray]:  # noqa: ANN001
    """Places and descriptors of the details of an RGB picture. The tool that makes the references uses it too."""
    import cv2

    # Evens out a shadow across the note.
    grey = cv2.createCLAHE(2.0, (8, 8)).apply(cv2.cvtColor(picture, cv2.COLOR_RGB2GRAY))
    points, descriptors = details.detectAndCompute(grey, None)
    if descriptors is None:
        return np.zeros((0, 2), np.float32), np.zeros((0, 128), np.float32)
    # RootSIFT: the square root of the share of each direction compares better than the bare numbers.
    shares = descriptors / (descriptors.sum(axis=1, keepdims=True) + 1e-6)
    return np.array([point.pt for point in points], np.float32), np.sqrt(shares).astype(np.float32)


def _looks_like_paper(corners: np.ndarray) -> bool:
    import cv2

    sides = np.linalg.norm(np.roll(corners, -1, axis=0) - corners, axis=1)
    opposite: Sequence[tuple[float, float]] = ((sides[0], sides[2]), (sides[1], sides[3]))
    return (
        cv2.isContourConvex(corners)
        and cv2.contourArea(corners, oriented=True) > 0  # not seen in a mirror
        and min(sides) > 20
        and all(max(pair) < _SLANT * min(pair) for pair in opposite)
    )
