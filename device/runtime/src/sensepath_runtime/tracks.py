"""Which thing in this picture is which one in the picture before, and how all its pictures were judged together.

A thing is followed only when both its place and its look say that it is the same one. When two would fit, it cannot be
told which is which, so both are judged anew: mixing up two alike phones is worse than having one picture less.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from statistics import median
from typing import Any

import numpy as np

from .ports import Detection, Matcher

#: So many pictures are judged together. The middle one counts, so one lucky or poor picture changes nothing.
PICTURES = 5
#: What was seen longer ago may be another thing by now.
_FORGET_SECONDS = 2.0
#: How far a thing moves across the picture between two looks when the person turns their head.
_MOVES = 0.3

Scores = dict[str, float]


@dataclass
class _Track:
    label: str
    x: float
    look: Any
    crop: np.ndarray | None
    seen_at: float
    scores: deque[Scores]

    def together(self) -> Scores:
        return {item: median(scores[item] for scores in self.scores) for item in self.scores[-1]}


class Tracks:
    def __init__(self, matcher: Matcher) -> None:
        self._matcher = matcher
        self._tracks: list[_Track] = []

    def follow(
        self, found: dict[int, Detection], looks: dict[int, Any], scores: dict[int, Scores], now: float
    ) -> dict[int, Scores]:
        """The scores of every thing in this picture, judged together with its pictures before."""
        recent = [track for track in self._tracks if now - track.seen_at <= _FORGET_SECONDS]
        fits = [(track, i) for track in recent for i, thing in found.items() if self._fits(track, thing, looks[i])]
        followed: dict[int, _Track] = {}
        for i, thing in found.items():
            mine = [track for track, other in fits if other == i]
            if len(mine) == 1 and sum(track is mine[0] for track, _ in fits) == 1:
                track = mine[0]
                if track.crop is not thing.crop:  # the camera may have no newer picture yet
                    track.scores.append(scores[i])
                track.x, track.look, track.crop, track.seen_at = thing.x, looks[i], thing.crop, now
            else:
                track = _Track(thing.label, thing.x, looks[i], thing.crop, now, deque([scores[i]], maxlen=PICTURES))
            followed[i] = track
        doubtful = [track for track, _ in fits]
        waiting = [track for track in recent if not any(track is other for other in doubtful)]
        self._tracks = [*followed.values(), *waiting]
        return {i: track.together() for i, track in followed.items()}

    def _fits(self, track: _Track, thing: Detection, look: Any) -> bool:
        return (
            track.label == thing.label
            and abs(track.x - thing.x) <= _MOVES
            and self._matcher.compare(track.look, look) >= self._matcher.threshold
        )
