"""Any webcam + ``model/detector.onnx`` on the laptop CPU: for trying a package without an OAK-D (no distance)."""

from __future__ import annotations

import threading
import time

from ..latest_frame import LatestFrame
from ..personal import cut
from ..ports import Detection
from .onnx_detector import OnnxDetector


class WebcamCamera:  # pragma: no cover - needs a camera
    def __init__(self, detector: OnnxDetector, index: int = 0) -> None:
        import cv2

        self._detector = detector
        self._capture = cv2.VideoCapture(index)
        self._latest = LatestFrame()
        threading.Thread(target=self._run, name="webcam", daemon=True).start()

    def latest(self) -> list[Detection]:
        return self._latest.get()

    def _run(self) -> None:
        while True:
            ok, frame = self._capture.read()
            if not ok:
                time.sleep(0.1)  # unplugged: do not spin the CPU
                continue
            image = frame[..., ::-1]  # OpenCV gives BGR
            width = image.shape[1]
            found = [
                Detection(label, score, min(1.0, (box[0] + box[2]) / 2 / width), None, crop=cut(image, box))
                for label, score, box in self._detector.detect(image)
            ]
            self._latest.put(found)
