"""How well a detector does on the validation photos, at the certainty from which the device speaks.

COCO evaluation gives mAP, which averages over every certainty. People ask something else: "of what
the model says, how much is right" (precision) and "of what is there, how much it finds" (recall),
for each thing, and what it takes for what. These are plain counts here, so that a page can say
"finds 8 of 11" and the reader sees how much proof there is.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from typing import Any

Detection = dict[str, Any]

#: The device names only what is at least this certain (``confidenceThreshold`` in its default settings).
SPEAKS_FROM = 0.5
#: Boxes of one class that overlap more are one thing (``iou_threshold`` of ``decode_yolox`` on the device).
SAME_THING = 0.45
#: A box is right when it overlaps the true one at least this much.
RIGHT_FROM = 0.5
#: From the least certainty the device ever takes to the highest its settings allow.
CURVE = tuple(step / 100 for step in range(30, 100, 5))


@dataclass(frozen=True)
class ClassQuality:
    label: str
    objects: int
    found: int
    #: How many times the model named the class, rightly or not.
    named: int
    ap50: float


@dataclass(frozen=True)
class ThresholdPoint:
    threshold: float
    found: int
    named: int


@dataclass(frozen=True)
class Confusion:
    label: str
    named_as: str
    count: int


@dataclass(frozen=True)
class Evaluation:
    threshold: float
    photos: int
    map75: float
    classes: tuple[ClassQuality, ...]
    curve: tuple[ThresholdPoint, ...]
    confusions: tuple[Confusion, ...]

    @property
    def precision(self) -> float:
        return _share(sum(c.found for c in self.classes), sum(c.named for c in self.classes))

    @property
    def recall(self) -> float:
        return _share(sum(c.found for c in self.classes), sum(c.objects for c in self.classes))


def evaluation_json(evaluation: Evaluation) -> dict[str, Any]:
    """The names the training service reads, over HTTPS and from the ``model.json`` of a release."""
    body = asdict(evaluation)
    for confusion in body["confusions"]:
        confusion["namedAs"] = confusion.pop("named_as")
    return body


def iou(a: Sequence[float], b: Sequence[float]) -> float:
    """Intersection over union of two [x, y, width, height] boxes."""
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    w = max(0.0, min(ax2, bx2) - max(a[0], b[0]))
    h = max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = w * h
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def evaluate(
    predictions: Sequence[Detection],
    truth: Sequence[Detection],
    labels: Sequence[str],
    photos: int,
    map75: float,
    ap50: Sequence[float],
) -> Evaluation:
    """Counts hits and mistakes. ``map75`` and ``ap50`` (one per label) come from the COCO evaluation."""
    boxes = _without_doubles([p for p in predictions if p["score"] >= CURVE[0]])
    hits = _matches(boxes, truth)

    def said(threshold: float) -> list[int]:
        return [n for n, box in enumerate(boxes) if box["score"] >= threshold]

    spoken = said(SPEAKS_FROM)
    objects = Counter(t["category_id"] for t in truth)
    named = Counter(boxes[n]["category_id"] for n in spoken)
    found = Counter(boxes[n]["category_id"] for n in spoken if n in hits)
    return Evaluation(
        threshold=SPEAKS_FROM,
        photos=photos,
        map75=map75,
        classes=tuple(ClassQuality(label, objects[i], found[i], named[i], ap50[i]) for i, label in enumerate(labels)),
        curve=tuple(ThresholdPoint(t, sum(n in hits for n in said(t)), len(said(t))) for t in CURVE),
        confusions=_confusions(boxes, spoken, hits, truth, labels),
    )


def _without_doubles(boxes: Sequence[Detection]) -> list[Detection]:
    """The device's own suppression of doubles. The result goes from the most to the least certain."""
    kept: list[Detection] = []
    same: dict[tuple[int, int], list[Detection]] = defaultdict(list)
    for box in sorted(boxes, key=lambda b: -b["score"]):
        others = same[box["image_id"], box["category_id"]]
        if all(iou(box["bbox"], other["bbox"]) < SAME_THING for other in others):
            others.append(box)
            kept.append(box)
    return kept


def _matches(boxes: Sequence[Detection], truth: Sequence[Detection]) -> dict[int, int]:
    """Box number -> number of the true object it found. The most certain boxes choose first, so leaving out
    the uncertain ones later does not change what the others found."""
    hits: dict[int, int] = {}
    used: set[int] = set()
    for n, box in enumerate(boxes):
        best, best_iou = None, RIGHT_FROM
        for i, t in enumerate(truth):
            if i in used or t["image_id"] != box["image_id"] or t["category_id"] != box["category_id"]:
                continue
            overlap = iou(box["bbox"], t["bbox"])
            if overlap >= best_iou:
                best, best_iou = i, overlap
        if best is not None:
            used.add(best)
            hits[n] = best
    return hits


def _confusions(
    boxes: Sequence[Detection], spoken: Sequence[int], hits: dict[int, int], truth: Sequence[Detection], labels: Sequence[str]
) -> tuple[Confusion, ...]:
    """Objects that were not found because the model called them something else; the most frequent first."""
    found = {hits[n] for n in spoken if n in hits}
    wrong = [n for n in spoken if n not in hits]
    counts: Counter[tuple[int, int]] = Counter()
    for i, t in enumerate(truth):
        if i in found:
            continue
        for n in wrong:
            box = boxes[n]
            if (
                box["image_id"] == t["image_id"]
                and box["category_id"] != t["category_id"]
                and iou(box["bbox"], t["bbox"]) >= RIGHT_FROM
            ):
                counts[t["category_id"], box["category_id"]] += 1
                wrong.remove(n)
                break
    ordered = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    return tuple(Confusion(labels[actual], labels[named_as], count) for (actual, named_as), count in ordered)


def _share(part: int, whole: int) -> float:
    return part / whole if whole else 0.0
