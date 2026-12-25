"""The description of a picture by its patches (a square grid of unit vectors), as the package's DINOv2 gives it."""

from __future__ import annotations

import numpy as np

#: How strongly the patches that do not look like the middle are pushed down.
_FOCUS = 8.0


def attention(patches: np.ndarray) -> np.ndarray:
    """The weight of each patch, 1 in all. Those that look like the middle of the crop count most: the edges are mostly table."""
    side = round(len(patches) ** 0.5)
    third = slice(side // 3, side - side // 3)
    middle = patches.reshape(side, side, -1)[third, third].mean((0, 1))
    weights = np.exp(_FOCUS * (patches @ middle))
    return weights / weights.sum()
