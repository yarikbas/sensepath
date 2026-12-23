"""A photo instead of a camera: tries a package's model, and the person's own things, without any hardware."""

from __future__ import annotations

from pathlib import Path

from ..personal import read_image
from ..ports import Detection
from .onnx_detector import OnnxDetector


class PhotoCamera:
    def __init__(self, detector: OnnxDetector, photo: Path) -> None:
        self._seen = detector.look(read_image(photo))

    def latest(self) -> list[Detection]:
        return list(self._seen)

    def close(self) -> None:
        pass
