"""Any webcam + ``model/detector.onnx`` on the laptop CPU: for trying a package without an OAK-D (no distance)."""

from __future__ import annotations

import threading
import time
from pathlib import Path

import numpy as np

from ..latest_frame import LatestFrame
from ..personal import crop_rgb
from ..ports import Detection
from ..yolox import decode_yolox

INPUT_SIZE = 416


class WebcamCamera:  # pragma: no cover - needs a camera
    def __init__(self, onnx: Path, labels: tuple[str, ...], index: int = 0, score_threshold: float = 0.3) -> None:
        import cv2
        import onnxruntime

        self._cv2 = cv2
        self._session = onnxruntime.InferenceSession(str(onnx), providers=["CPUExecutionProvider"])
        self._input = self._session.get_inputs()[0].name
        self._capture = cv2.VideoCapture(index)
        self._labels = labels
        self._threshold = score_threshold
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
            # YOLOX preprocessing: letterbox to a square, BGR, CHW, no normalisation.
            h, w = frame.shape[:2]
            scale = min(INPUT_SIZE / h, INPUT_SIZE / w)
            resized = self._cv2.resize(frame, (int(w * scale), int(h * scale)))
            padded = np.full((INPUT_SIZE, INPUT_SIZE, 3), 114, dtype=np.uint8)
            padded[: resized.shape[0], : resized.shape[1]] = resized
            tensor = padded.transpose(2, 0, 1)[None].astype(np.float32)
            output = self._session.run(None, {self._input: tensor})[0]
            found = [
                Detection(
                    self._labels[label],
                    score,
                    min(1.0, x * INPUT_SIZE / (w * scale)),
                    None,
                    crop=crop_rgb(frame, tuple(v / scale for v in box)),
                )
                for label, score, x, box in decode_yolox(output, INPUT_SIZE, score_threshold=self._threshold)
            ]
            self._latest.put(found)
