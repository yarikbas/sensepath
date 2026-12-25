"""Any webcam + ``model/detector.onnx`` on the laptop CPU: for trying a package without an OAK-D (no distance)."""

from __future__ import annotations

import threading
import time

import numpy as np

from ..latest_frame import LatestFrame
from ..ports import Detection
from .onnx_detector import OnnxDetector


class WebcamCamera:  # pragma: no cover - needs a camera
    def __init__(self, detector: OnnxDetector, index: int = 0) -> None:
        import cv2

        self._detector = detector
        self._capture = cv2.VideoCapture(index)
        # The detector makes the picture small itself; a text needs all the camera has.
        self._capture.set(cv2.CAP_PROP_FRAME_WIDTH, 1920)
        self._capture.set(cv2.CAP_PROP_FRAME_HEIGHT, 1080)
        self._latest = LatestFrame()
        self._picture: np.ndarray | None = None
        self._closed = threading.Event()
        self._thread = threading.Thread(target=self._run, name="webcam", daemon=True)
        self._thread.start()

    def latest(self) -> list[Detection]:
        return self._latest.get()

    def picture(self) -> np.ndarray:
        self._latest.get()  # too old a picture is no picture
        assert self._picture is not None
        return self._picture

    def close(self) -> None:
        self._closed.set()
        self._thread.join(timeout=5)  # the capture may not be released while it is being read
        self._capture.release()

    def _run(self) -> None:
        while not self._closed.is_set():
            ok, frame = self._capture.read()
            if not ok:
                time.sleep(0.1)  # unplugged: do not spin the CPU
                continue
            picture = np.ascontiguousarray(frame[..., ::-1])  # OpenCV gives BGR
            taken = self._latest.now()
            found = self._detector.look(picture)
            self._picture = picture
            self._latest.put(found, taken)
