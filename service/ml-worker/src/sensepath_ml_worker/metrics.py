"""Precision and recall at one operating point, from COCO-format detections.

COCO evaluation gives mAP; the admin page also shows "of what the model says, how much is right"
(precision) and "of what is there, how much it finds" (recall) at the confidence the device uses.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

Detection = dict[str, Any]


def iou(a: Sequence[float], b: Sequence[float]) -> float:
    """Intersection over union of two [x, y, width, height] boxes."""
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    w = max(0.0, min(ax2, bx2) - max(a[0], b[0]))
    h = max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = w * h
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def precision_recall(
    predictions: Sequence[Detection],
    truth: Sequence[Detection],
    iou_threshold: float = 0.5,
    score_threshold: float = 0.3,
) -> tuple[float, float]:
    """Greedy matching, most confident first: each true box can be found once, by the same class."""
    kept = sorted((p for p in predictions if p["score"] >= score_threshold), key=lambda p: -p["score"])
    used: set[int] = set()
    hits = 0
    for p in kept:
        best, best_iou = None, iou_threshold
        for i, t in enumerate(truth):
            if i in used or t["image_id"] != p["image_id"] or t["category_id"] != p["category_id"]:
                continue
            overlap = iou(p["bbox"], t["bbox"])
            if overlap >= best_iou:
                best, best_iou = i, overlap
        if best is not None:
            used.add(best)
            hits += 1
    precision = hits / len(kept) if kept else 0.0
    recall = hits / len(truth) if truth else 0.0
    return precision, recall
