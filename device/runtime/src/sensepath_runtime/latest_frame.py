"""The newest result of a camera thread, which knows when it is too old to be told to a walking person."""

from __future__ import annotations

import threading
import time
from collections.abc import Callable

from .ports import CameraUnavailableError, Detection

MAX_AGE_SECONDS = 3.0
#: The camera loads its model and focuses before the first picture.
START_SECONDS = 15.0


class LatestFrame:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._started = clock()
        self._at: float | None = None
        self._found: list[Detection] = []
        self._lock = threading.Lock()

    def now(self) -> float:
        """For ``put``: the moment a picture was taken, when finding the things on it takes long."""
        return self._clock()

    def put(self, found: list[Detection], taken: float | None = None) -> None:
        with self._lock:
            self._found, self._at = found, self._clock() if taken is None else taken

    def get(self) -> list[Detection]:
        """The last detections; raises CameraUnavailableError when the camera has stopped giving pictures."""
        with self._lock:
            now = self._clock()
            if self._at is None:
                raise CameraUnavailableError("cameraStarting" if now - self._started < START_SECONDS else "cameraLost")
            if now - self._at > MAX_AGE_SECONDS:
                raise CameraUnavailableError("cameraLost")
            return list(self._found)
