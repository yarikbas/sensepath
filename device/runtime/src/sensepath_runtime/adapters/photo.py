"""A photo instead of a camera: tries a package's model, and the person's own things, without any hardware."""

from __future__ import annotations

from pathlib import Path

import numpy as np

from ..personal import read_image
from ..ports import Detection
from .onnx_detector import OnnxDetector


class PhotoCamera:
    def __init__(self, detector: OnnxDetector, photo: Path) -> None:
        self._picture = read_image(photo)
        self._seen = detector.look(self._picture)

    def latest(self) -> list[Detection]:
        return list(self._seen)

    def picture(self) -> np.ndarray:
        return self._picture

    def close(self) -> None:
        pass
