"""Turns the raw YOLOX output (exported without the decode step, see ml-worker) into boxes.

Each row of the output is one grid cell at stride 8, 16 or 32: x/y offsets inside the cell,
log width/height in strides, objectness and one score per class. The YOLOX head applies the sigmoid
itself when it is exported, so the scores are already 0..1 and must not be squashed again.
"""

from __future__ import annotations

import numpy as np

Box = tuple[float, float, float, float]

#: Side of the square picture the detector takes.
INPUT_SIZE = 416
#: The lowest threshold a person can choose on the website. The phrases leave out what is below the chosen one.
LOWEST_THRESHOLD = 0.2
#: How little the detector must believe that there is anything at all, when another model says what it is.
_LOWEST_OBJECTNESS = 0.03
#: Two boxes of one kind that share so much of their area (intersection over union) are one thing.
SAME_THING = 0.45
#: Each place costs the other model time.
_MOST_PLACES = 12


def decode_yolox(
    output: np.ndarray,
    input_size: int,
    strides: tuple[int, ...] = (8, 16, 32),
    score_threshold: float = LOWEST_THRESHOLD,
    iou_threshold: float = SAME_THING,
) -> list[tuple[int, float, float, Box]]:
    """Returns (class index, score, x centre 0..1, box in input pixels) for every kept object."""
    raw, centres, boxes = _decode(output, input_size, strides)
    objectness = raw[:, 4]
    class_scores = raw[:, 5:]
    labels = class_scores.argmax(axis=1)
    scores = objectness * class_scores[np.arange(len(labels)), labels]

    keep = np.flatnonzero(scores >= score_threshold)
    keep = keep[np.argsort(-scores[keep])]
    chosen = one_box_each(keep, labels, boxes, iou_threshold)
    return [
        (int(labels[i]), float(scores[i]), float(centres[i, 0] / input_size), tuple(float(v) for v in boxes[i])) for i in chosen
    ]


def one_box_each(order: np.ndarray, labels: np.ndarray, boxes: np.ndarray, iou_threshold: float = SAME_THING) -> list[int]:
    """The rows of ``order`` (the most certain first) without the ones that show a thing again."""
    chosen: list[int] = []
    for i in order:
        if all(labels[j] != labels[i] or _iou(boxes[i], boxes[j]) < iou_threshold for j in chosen):
            chosen.append(int(i))
    return chosen


def propose_yolox(output: np.ndarray, input_size: int, strides: tuple[int, ...] = (8, 16, 32)) -> list[tuple[float, float, Box]]:
    """(objectness, x centre 0..1, box in input pixels) for the places where something is, whatever it may be."""
    raw, centres, boxes = _decode(output, input_size, strides)
    objectness = raw[:, 4]
    chosen: list[int] = []
    for i in np.argsort(-objectness):
        if objectness[i] < _LOWEST_OBJECTNESS or len(chosen) == _MOST_PLACES:
            break
        if all(_iou(boxes[i], boxes[j]) < SAME_THING for j in chosen):
            chosen.append(int(i))
    return [(float(objectness[i]), float(centres[i, 0] / input_size), tuple(float(v) for v in boxes[i])) for i in chosen]


def read_yolox(output: np.ndarray, labels: tuple[str, ...], places: bool) -> list[tuple[str, float, float, Box]]:
    """(label, certainty, x centre 0..1, box in input pixels). With ``places`` nothing has a label yet."""
    if places:
        return [("", *place) for place in propose_yolox(output, INPUT_SIZE)]
    return [(labels[label], score, x, box) for label, score, x, box in decode_yolox(output, INPUT_SIZE)]


def _decode(output: np.ndarray, input_size: int, strides: tuple[int, ...]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The rows as they are, their centres and their boxes in input pixels."""
    raw = np.asarray(output, dtype=np.float32).reshape(-1, output.shape[-1])
    grids, cell_strides = [], []
    for stride in strides:
        side = input_size // stride
        ys, xs = np.meshgrid(np.arange(side), np.arange(side), indexing="ij")
        grids.append(np.stack((xs, ys), axis=-1).reshape(-1, 2))
        cell_strides.append(np.full((side * side, 1), stride))
    grid = np.concatenate(grids).astype(np.float32)
    stride_col = np.concatenate(cell_strides).astype(np.float32)

    centres = (raw[:, :2] + grid) * stride_col
    sizes = np.exp(raw[:, 2:4]) * stride_col
    return raw, centres, np.concatenate((centres - sizes / 2, centres + sizes / 2), axis=1)


def _iou(a: np.ndarray, b: np.ndarray) -> float:
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, x1 - x0) * max(0.0, y1 - y0)
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return float(inter / union) if union > 0 else 0.0
