"""Puts together what the OAK-D sends in three separate streams about one and the same moment.

The detector is slower than the cameras. Taking the newest depth for its answer measures the distance to whatever
is in that place now, while the person or the camera has already moved. When there is no depth of the right moment, the
distance is left out: silence about it is safer than a wrong number.
"""

from __future__ import annotations

from collections import deque
from datetime import timedelta
from typing import Any, Protocol

#: At a walking pace this is about 15 cm, and the distance is spoken in half-metre steps.
MAX_DEPTH_GAP = timedelta(milliseconds=100)
#: Two seconds at 30 frames a second: longer than the detector thinks.
DEPTH_FRAMES = 60


class _Queue(Protocol):
    def get(self) -> Any: ...

    def tryGetAll(self) -> list[Any]: ...  # noqa: N802 - DepthAI's name


class RecentDepth:
    """What the stereo pair has seen lately."""

    def __init__(self, queue: _Queue) -> None:
        self._queue = queue
        self._frames: deque[Any] = deque(maxlen=DEPTH_FRAMES)

    def keep(self) -> None:
        """Takes over what has come, before the queue drops it."""
        self._frames.extend(self._queue.tryGetAll())

    def at(self, moment: timedelta) -> Any:
        """The depth nearest to the moment, or None when none is near enough."""
        self.keep()

        def gap(frame: Any) -> timedelta:
            return abs(frame.getTimestampDevice() - moment)

        nearest = min(self._frames, key=gap, default=None)
        return nearest if nearest is not None and gap(nearest) <= MAX_DEPTH_GAP else None


class SameFrame:
    """``network`` are the detector's answers, ``pictures`` what it looked at, ``depth`` the stereo pair."""

    def __init__(self, network: _Queue, pictures: _Queue, depth: _Queue) -> None:
        self._network = network
        self._pictures = pictures
        self._depth = RecentDepth(depth)
        self._picture: Any = None

    def next(self) -> tuple[Any, Any, Any]:
        """Waits for the next answer; returns it with its picture and depth, or None instead of those."""
        answer = self._network.get()
        number = answer.getSequenceNum()
        while self._picture is None or self._picture.getSequenceNum() < number:
            self._picture = self._pictures.get()
        self._depth.keep()
        if self._picture.getSequenceNum() != number:
            return answer, None, None
        return answer, self._picture, self._depth.at(self._picture.getTimestampDevice())
