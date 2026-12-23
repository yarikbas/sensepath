"""Which way a page is held and in what order its lines are read.

A line is its four corners (x, y) in the picture. Nothing here looks at the picture itself.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

#: Pieces on one level belong to one row when the gap between them is at most this many heights of the text.
_WORD_GAP = 1.5
#: Lines at least this many heights long, side by side, are columns; anything shorter is a row of a table or a receipt.
_COLUMN = 8.0


def reading_direction(lines: Sequence[np.ndarray]) -> np.ndarray:
    """Unit vector along the text, for a page that is not upside down (or, lying on its side, reads downwards)."""
    total = np.zeros(2)
    for corners in lines:
        sides = corners[1] - corners[0], corners[2] - corners[1]
        longer, shorter = sorted(sides, key=np.linalg.norm, reverse=True)
        # A vector and its opposite are the same line, so the doubled angle is averaged. A square says nothing.
        angle = 2 * np.arctan2(longer[1], longer[0])
        weight = np.linalg.norm(longer) - np.linalg.norm(shorter)
        total += weight * np.array([np.cos(angle), np.sin(angle)])
    angle = np.arctan2(total[1], total[0]) / 2
    if angle < -np.pi / 4:
        angle += np.pi
    return np.array([np.cos(angle), np.sin(angle)])


def upright(corners: np.ndarray, direction: np.ndarray) -> np.ndarray:
    """The corners as top left, top right, bottom right, bottom left of a reader who holds the page the right way."""
    along, down = _axes(corners, direction)
    order = [np.argmin(along + down), np.argmax(along - down), np.argmax(along + down), np.argmin(along - down)]
    return corners[order]


def rows_in_order(lines: Sequence[np.ndarray], direction: np.ndarray) -> list[list[int]]:
    """Indices of the lines (as :func:`upright` gives them): rows from the first to the last, each from its beginning."""
    pieces = [_piece(corners, direction) for corners in lines]
    rows: list[list[int]] = []
    for i in sorted(range(len(pieces)), key=lambda i: pieces[i].start):
        row = next((row for row in rows if pieces[row[-1]].goes_on_with(pieces[i])), None)
        if row is None:
            rows.append([i])
        else:
            row.append(i)
    boxes = [_joined([pieces[i] for i in row]) for row in rows]
    return [rows[i] for i in _in_order(boxes)]


def cut_sides(lines: Sequence[np.ndarray], width: int, height: int) -> tuple[str, ...]:
    """At which edges of the picture the text goes on."""
    if not lines:
        return ()
    margin = 3
    points = np.concatenate(lines)
    left, top = points.min(axis=0)
    right, bottom = points.max(axis=0)
    sides = {
        "left": left <= margin,
        "right": right >= width - 1 - margin,
        "above": top <= margin,
        "below": bottom >= height - 1 - margin,
    }
    return tuple(side for side, cut in sides.items() if cut)


def _axes(corners: np.ndarray, direction: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return corners @ direction, corners @ np.array([-direction[1], direction[0]])


@dataclass(frozen=True)
class _Piece:
    """A rectangle in the page's own directions: ``start``-``end`` along the text, ``top``-``bottom`` down the page."""

    start: float
    end: float
    top: float
    bottom: float

    @property
    def height(self) -> float:
        return self.bottom - self.top

    @property
    def middle(self) -> float:
        return (self.top + self.bottom) / 2

    @property
    def is_column(self) -> bool:
        return self.end - self.start >= _COLUMN * self.height

    def goes_on_with(self, other: _Piece) -> bool:
        if abs(self.middle - other.middle) > min(self.height, other.height) / 2:
            return False
        near = other.start - self.end <= _WORD_GAP * max(self.height, other.height)
        return near or not (self.is_column and other.is_column)

    def comes_before(self, other: _Piece, between: Sequence[_Piece]) -> bool:
        if self.start < other.end and other.start < self.end:
            return self.middle < other.middle
        # The left column first, unless something wide lies between them, such as the title of the next section.
        top, bottom = sorted((self.middle, other.middle))
        parted = any(
            top < p.middle < bottom and p.start < min(self.end, other.end) and p.end > max(self.start, other.start)
            for p in between
        )
        return self.middle < other.middle if parted else self.start < other.start


def _piece(corners: np.ndarray, direction: np.ndarray) -> _Piece:
    along, down = _axes(corners, direction)
    # A slanted line must not look taller than its letters, so the height is that of its short side.
    middle, half = down.mean(), np.linalg.norm(corners[3] - corners[0]) / 2
    return _Piece(along.min(), along.max(), middle - half, middle + half)


def _joined(pieces: Sequence[_Piece]) -> _Piece:
    return _Piece(
        min(p.start for p in pieces), max(p.end for p in pieces), min(p.top for p in pieces), max(p.bottom for p in pieces)
    )


def _in_order(boxes: Sequence[_Piece]) -> list[int]:
    """Takes, again and again, the highest box that nothing else has to come before."""
    left = sorted(range(len(boxes)), key=lambda i: boxes[i].middle)
    order = []
    while left:
        free = (i for i in left if not any(boxes[j].comes_before(boxes[i], boxes) for j in left if j != i))
        # Boxes in a circle: the highest one breaks it.
        order.append(next(free, left[0]))
        left.remove(order[-1])
    return order
