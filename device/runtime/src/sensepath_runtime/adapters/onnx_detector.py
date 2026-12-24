"""The package's ``model/detector.onnx`` on this computer's CPU.

The webcam uses it for every frame. With an OAK-D the camera's chip does that work, and this one only looks at the
reference photos of the person's own things once, at start.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from pathlib import Path

import numpy as np
from PIL import Image

from ..personal import cut
from ..ports import Detection
from ..ready_boxes import ReadyBoxes
from ..yolox import INPUT_SIZE, Box, read_yolox


class OnnxDetector:
    def __init__(
        self,
        run: Callable[[np.ndarray], np.ndarray],
        labels: tuple[str, ...],
        places: bool = False,
        ready: ReadyBoxes | None = None,
    ) -> None:
        """``places``: only says where something is; the label stays empty and the certainty is that anything is there.

        ``ready``: how to talk to a model that gives finished boxes; without it the model is YOLOX.
        """
        self._run = run
        self._labels = labels
        self._places = places
        self._ready = ready

    @classmethod
    def described(
        cls, run: Callable[[np.ndarray], np.ndarray], labels: tuple[str, ...], metadata: Mapping[str, str], places: bool = False
    ) -> OnnxDetector:
        """The model's own file says what kind it is."""
        ready = ReadyBoxes.from_metadata(metadata)
        if ready is not None:
            ready.check(run, labels)
        return cls(run, labels, places, ready)

    @classmethod
    def open(cls, onnx: Path, labels: tuple[str, ...], places: bool = False) -> OnnxDetector:  # pragma: no cover - needs a model
        import onnxruntime

        session = onnxruntime.InferenceSession(str(onnx), providers=["CPUExecutionProvider"])
        name = session.get_inputs()[0].name
        return cls.described(
            lambda tensor: session.run(None, {name: tensor})[0], labels, session.get_modelmeta().custom_metadata_map, places
        )

    def detect(self, image: np.ndarray) -> list[tuple[str, float, Box]]:
        """(class key, certainty, box in pixels of ``image``) for every object on an RGB picture, the most certain first."""
        if self._ready is not None:
            return self._ready.read(self._run(self._ready.fit(image)), self._labels, self._places, image.shape[1::-1])
        tensor, scale = _fit(image)
        found = read_yolox(self._run(tensor), self._labels, self._places)
        return [(label, score, tuple(v / scale for v in box)) for label, score, _, box in found]

    def look(self, image: np.ndarray) -> list[Detection]:
        """The same for the runtime. One camera cannot tell the distance."""
        width = image.shape[1]
        return [
            Detection(label, score, min(1.0, (box[0] + box[2]) / 2 / width), None, crop=cut(image, box))
            for label, score, box in self.detect(image)
        ]

    def cut_out(self, image: np.ndarray, class_key: str) -> np.ndarray | None:
        """The part of the picture with the object of this class, or None when there is none."""
        return next((cut(image, box) for label, _, box in self.detect(image) if label == class_key), None)


def _fit(image: np.ndarray) -> tuple[np.ndarray, float]:
    """YOLOX preprocessing: top left in a grey square, BGR, CHW, no normalisation."""
    height, width = image.shape[:2]
    scale = min(INPUT_SIZE / height, INPUT_SIZE / width)
    size = (max(1, int(width * scale)), max(1, int(height * scale)))
    resized = np.asarray(Image.fromarray(image).resize(size, Image.Resampling.BILINEAR))
    square = np.full((INPUT_SIZE, INPUT_SIZE, 3), 114, dtype=np.uint8)
    square[: size[1], : size[0]] = resized[..., ::-1]
    return square.transpose(2, 0, 1)[None].astype(np.float32), scale
