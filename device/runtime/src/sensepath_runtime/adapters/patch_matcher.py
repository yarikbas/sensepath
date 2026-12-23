"""The package's ``specialists/own-things.onnx``: is this the person's own thing or another one of its kind?

The network describes a picture by patches (a 16 x 16 grid for the shipped DINOv2 ViT-S/14), each as a unit vector. A
patch of one picture looks for the most alike patch anywhere in the other one, so a turned or moved key ring still finds
its parts, and a scratch or a label counts where one vector for the whole picture would lose it. Patches that look like
the middle of the crop weigh more: the edges are mostly table. The colours are a second, smaller opinion.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from PIL import Image

from ..package import OwnThingsModel
from ..personal import ColorHistogramMatcher

#: How strongly the patches that do not look like the middle are pushed down.
_FOCUS = 8.0
#: The colours against the patches (1.0). Measured together with the thresholds, see the README of the packager.
_COLOUR = 0.3


@dataclass(frozen=True)
class Look:
    patches: np.ndarray
    weights: np.ndarray
    colours: np.ndarray


class PatchMatcher:
    def __init__(self, run: Callable[[np.ndarray], np.ndarray], input_size: int, threshold: float, sure_threshold: float) -> None:
        self._run = run
        self._size = input_size
        self._colours = ColorHistogramMatcher()
        self.threshold = threshold
        self.sure_threshold = sure_threshold

    @classmethod
    def open(cls, model: OwnThingsModel) -> PatchMatcher:  # pragma: no cover - needs a model
        import onnxruntime

        session = onnxruntime.InferenceSession(str(model.path), providers=["CPUExecutionProvider"])
        name = session.get_inputs()[0].name
        return cls(lambda tensor: session.run(None, {name: tensor})[0], model.input_size, model.threshold, model.sure_threshold)

    def look(self, image: np.ndarray) -> Look:
        square = Image.fromarray(image).resize((self._size, self._size), Image.Resampling.BICUBIC)
        patches = self._run(np.asarray(square, dtype=np.float32).transpose(2, 0, 1)[None])[0]
        side = round(len(patches) ** 0.5)
        third = slice(side // 3, side - side // 3)
        middle = patches.reshape(side, side, -1)[third, third].mean((0, 1))
        weights = np.exp(_FOCUS * (patches @ middle))
        return Look(patches, weights / weights.sum(), self._colours.look(image))

    def compare(self, look: Look, reference: Look) -> float:
        alike = look.patches @ reference.patches.T
        patches = (alike.max(1) @ look.weights + alike.max(0) @ reference.weights) / 2
        colours = self._colours.compare(look.colours, reference.colours)
        return float((patches + _COLOUR * colours) / (1 + _COLOUR))
