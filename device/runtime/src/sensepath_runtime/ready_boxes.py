"""Detectors that give finished boxes, such as the transformers RF-DETR and D-FINE.

They run only on the computer: the chip of the OAK-D S2 cannot. Everything special about a network is inside its ONNX
file, so this contract is the same for all of them. Its metadata has ``sensepath.detector``: ``{"kind": "boxes",
"size": 384}``. The input is the whole picture stretched to ``size`` x ``size``, RGB, CHW, float 0..255. The output is one
row for every box: x0, y0, x1, y1 as shares of the picture, then a certainty 0..1 for each class.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from dataclasses import dataclass

import numpy as np
from PIL import Image

from .yolox import LOWEST_THRESHOLD, Box, one_box_each


class UnknownDetectorError(ValueError):
    """The model needs a newer program on the device."""


@dataclass(frozen=True)
class ReadyBoxes:
    size: int

    #: The key in the metadata of ``detector.onnx``.
    KEY = "sensepath.detector"

    @classmethod
    def from_metadata(cls, metadata: Mapping[str, str]) -> ReadyBoxes | None:
        """None for a file that says nothing: it is YOLOX."""
        if cls.KEY not in metadata:
            return None
        try:
            data = json.loads(metadata[cls.KEY])
            if data["kind"] == "boxes":
                if (size := int(data["size"])) < 1:
                    raise ValueError(f"size {size}")
                return cls(size)
        except (ValueError, KeyError, TypeError) as error:
            raise UnknownDetectorError(f"the description of the detector cannot be read: {error}") from error
        raise UnknownDetectorError(f"unknown kind of detector: {data['kind']}")

    def check(self, run: Callable[[np.ndarray], np.ndarray], labels: tuple[str, ...]) -> None:
        """One empty picture: a file that does not do what it says must stop the start, not the camera later."""
        columns = run(np.zeros((1, 3, self.size, self.size), dtype=np.float32)).shape[-1]
        if columns != 4 + len(labels):
            raise UnknownDetectorError(f"the detector gives {columns} numbers for a box instead of {4 + len(labels)}")

    def fit(self, image: np.ndarray) -> np.ndarray:
        resized = np.asarray(Image.fromarray(image).resize((self.size, self.size), Image.Resampling.BILINEAR))
        return resized.transpose(2, 0, 1)[None].astype(np.float32)

    def read(
        self, output: np.ndarray, labels: tuple[str, ...], places: bool, size: tuple[int, int]
    ) -> list[tuple[str, float, Box]]:
        """(label, certainty, box in pixels of the picture), the most certain first. With ``places`` nothing has a label yet."""
        rows = output.reshape(-1, 4 + len(labels))
        classes, scores = rows[:, 4:].argmax(axis=1), rows[:, 4:].max(axis=1, initial=0)
        pixels = rows[:, :4].clip(0, 1) * (*size, *size)
        order = np.argsort(-scores)
        order = order[scores[order] >= LOWEST_THRESHOLD]
        kinds = np.zeros_like(classes) if places else classes
        return [
            ("" if places else labels[classes[i]], float(scores[i]), tuple(float(v) for v in pixels[i]))
            for i in one_box_each(order, kinds, pixels)
        ]
