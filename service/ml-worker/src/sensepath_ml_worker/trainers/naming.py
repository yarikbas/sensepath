"""Teaches a second model to name what the detector finds.

A detector learns from few photos where a thing is much sooner than what it is. DINOv2 (``models/eyes.onnx``) has seen
142 million pictures and describes a thing well without any training. So the detector proposes places, and a small table,
the head, turns the description of each place into one of the dataset's kinds or into "nothing of ours". The head is
fitted in minutes on a CPU, and every kind counts the same in it however many photos it has.

The head travels in the metadata of the detector's ONNX file. The packager adds the eyes to a package when it finds a head
made for them, and the device does there what ``NamedDetector`` does here (``namer.py`` of the runtime). Numbers: README.md.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import random
from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from itertools import batched
from pathlib import Path
from typing import Any

import numpy as np
import onnx
import onnxruntime
import torch
from PIL import Image
from yolox.utils import demo_postprocess

from ..dataset import PreparedDataset
from ..metrics import SAME_THING

log = logging.getLogger(__name__)

EYES = Path(__file__).parents[1] / "models" / "eyes.onnx"
HEAD_KEY = "sensepath.head"

_DETECTOR_SIDE = 416
_EYES_SIDE = 224

# The same numbers as on the device (``yolox.py``, ``patches.py`` of the runtime).
_LOWEST_OBJECTNESS = 0.03
_MOST_PLACES = 12
_FOCUS = 8.0
_OBJECTNESS_POWER = 0.25

# What the head learns from.
_EXAMPLES_OF_A_KIND = 200
_RARE = 90  # a kind with fewer boxes shows each of them several times, moved a little
_VIEWS_OF_A_RARE_BOX = 4
_SMALLEST_EXAMPLE = 32  # side in the detector's pixels
_PHOTOS_FOR_NOTHING = 1300
_EXAMPLES_OF_NOTHING = 7000
_NOTHING_COUNTS = 3.0  # as much as three kinds: most places hold nothing of ours
_WEIGHT_DECAY = 1e-3

Box = tuple[float, float, float, float]  # left, top, right, bottom in pixels of the photo


@dataclass(frozen=True)
class Head:
    """A linear classifier over the descriptions; its last column is "nothing of ours"."""

    labels: tuple[str, ...]
    weights: np.ndarray
    bias: np.ndarray

    def chances(self, looks: np.ndarray) -> np.ndarray:
        scores = looks @ self.weights + self.bias
        scores = np.exp(scores - scores.max(1, keepdims=True))
        return scores / scores.sum(1, keepdims=True)


class Eyes:
    def __init__(self, path: Path = EYES) -> None:
        with path.open("rb") as file:
            self.digest = hashlib.file_digest(file, "sha256").hexdigest()
        self._session = onnxruntime.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        self._input = self._session.get_inputs()[0].name

    def look(self, crops: Iterable[np.ndarray]) -> np.ndarray:
        """One unit vector for each crop. Crops are taken a few at a time, so there may be many."""
        looks = [_describe(self._run(np.stack([_square(crop) for crop in few]))) for few in batched(crops, 16)]
        return np.concatenate(looks)

    def _run(self, pictures: np.ndarray) -> np.ndarray:
        return self._session.run(None, {self._input: pictures})[0]


class NamedDetector:
    """The detector and the eyes together, as the device uses them."""

    def __init__(self, detector: Path, eyes: Eyes, head: Head) -> None:
        self._places = _Places(detector)
        self._eyes = eyes
        self._head = head

    def __call__(self, photo: np.ndarray) -> list[tuple[int, float, Box]]:
        """(index of the label, certainty, box) of everything found."""
        places = [(box, certainty) for box, certainty in self._places(photo) if _cut(photo, box) is not None]
        if not places:
            return []
        chances = self._head.chances(self._eyes.look(_cut(photo, box) for box, _ in places))
        kinds = chances[:, :-1].argmax(1)
        return [
            (int(kind), float(chance[kind] * objectness**_OBJECTNESS_POWER), box)
            for kind, chance, (box, objectness) in zip(kinds, chances, places, strict=True)
        ]


def fit_head(detector: Path, dataset: PreparedDataset, eyes: Eyes) -> Head:
    """Learns from the training photos only: from their boxes, and from the places where the detector sees something else."""
    answers: list[int] = []

    def crops() -> Iterator[np.ndarray]:
        for crop, answer in _examples(detector, dataset):
            answers.append(answer)
            yield crop

    looks = eyes.look(crops())
    log.info("Fitting the names on %d pictures", len(answers))
    return _fit(looks, np.array(answers), dataset.labels)


def write_head(detector: Path, head: Head, eyes: Eyes) -> None:
    pack = lambda values: base64.b64encode(values.astype("<f4").tobytes()).decode()  # noqa: E731
    text = json.dumps(
        {
            "labels": head.labels,
            "eyes": eyes.digest,
            "weights": pack(head.weights),
            "bias": pack(head.bias),
            "objectnessPower": _OBJECTNESS_POWER,
        }
    )
    model = onnx.load(str(detector))
    others = [prop for prop in model.metadata_props if prop.key != HEAD_KEY]
    del model.metadata_props[:]
    model.metadata_props.extend([*others, onnx.StringStringEntryProto(key=HEAD_KEY, value=text)])
    onnx.save(model, str(detector))


def read_head(detector: Path, eyes: Eyes) -> Head | None:
    """None when the detector has no head, or one that was made for other eyes."""
    text = onnxruntime.InferenceSession(str(detector), providers=["CPUExecutionProvider"]).get_modelmeta().custom_metadata_map
    data = json.loads(text.get(HEAD_KEY, "{}"))
    if data.get("eyes") != eyes.digest:
        return None
    read = lambda name: np.frombuffer(base64.b64decode(data[name]), dtype="<f4")  # noqa: E731
    return Head(tuple(data["labels"]), read("weights").reshape(-1, len(data["labels"]) + 1), read("bias"))


def find_all(detector: NamedDetector, photos: Path, annotations: Path) -> list[dict[str, Any]]:
    """What the two find on the photos of a COCO file, in COCO's form."""
    found = []
    for image in json.loads(annotations.read_text())["images"]:
        for kind, certainty, (left, top, right, bottom) in detector(_read(photos / image["file_name"])):
            box = [left, top, right - left, bottom - top]
            found.append({"image_id": image["id"], "category_id": kind, "bbox": box, "score": certainty})
    return found


class _Places:
    """Where the detector sees something, whatever it takes it for."""

    def __init__(self, detector: Path) -> None:
        self._session = onnxruntime.InferenceSession(str(detector), providers=["CPUExecutionProvider"])

    def __call__(self, photo: np.ndarray) -> list[tuple[Box, float]]:
        square, scale = _fit_in(photo)
        (raw,) = self._session.run(["output"], {"images": square})
        rows = demo_postprocess(raw, (_DETECTOR_SIDE, _DETECTOR_SIDE))[0]
        half = rows[:, 2:4] / 2
        boxes = np.concatenate((rows[:, :2] - half, rows[:, :2] + half), axis=1) / scale
        chosen: list[int] = []
        for i in np.argsort(-rows[:, 4]):
            if rows[i, 4] < _LOWEST_OBJECTNESS or len(chosen) == _MOST_PLACES:
                break
            if not chosen or _overlaps(boxes[i], boxes[chosen]).max() < SAME_THING:
                chosen.append(int(i))
        return [(tuple(float(v) for v in boxes[i]), float(rows[i, 4])) for i in chosen]


def _examples(detector: Path, dataset: PreparedDataset) -> Iterator[tuple[np.ndarray, int]]:
    """Crops with the index of their label, or the number of labels for "nothing of ours"."""
    truth = json.loads(dataset.train_annotations.read_text())
    images = {image["id"]: image for image in truth["images"]}
    boxes: dict[int, list[tuple[Box, int]]] = defaultdict(list)
    for a in truth["annotations"]:
        left, top, width, height = a["bbox"]
        boxes[a["image_id"]].append(((left, top, left + width, top + height), a["category_id"]))

    chance = random.Random(0)  # the same photos always give the same head
    views = _views(boxes, images, chance)
    order = sorted(images)
    chance.shuffle(order)
    places, nothing, left_over = _Places(detector), len(dataset.labels), _EXAMPLES_OF_NOTHING
    for number, image_id in enumerate(order):
        search = number < _PHOTOS_FOR_NOTHING and left_over > 0
        if not search and image_id not in views:
            continue
        photo = _read(dataset.root / "train2017" / images[image_id]["file_name"])
        for box, kind, mirrored in views.get(image_id, ()):
            if (crop := _cut(photo, box)) is not None:
                yield crop[:, ::-1] if mirrored else crop, kind
        if not search:
            continue
        for box, _ in places(photo):
            kind = _what_is_there(box, boxes[image_id], nothing)
            if kind is not None and (crop := _cut(photo, box)) is not None:
                left_over -= 1
                yield crop, kind


def _views(
    boxes: dict[int, list[tuple[Box, int]]], images: dict[int, Any], chance: random.Random
) -> dict[int, list[tuple[Box, int, bool]]]:
    """The labelled boxes to learn from, by photo."""
    by_kind: dict[int, list[tuple[int, Box]]] = defaultdict(list)
    for image_id, labelled in boxes.items():
        scale = _DETECTOR_SIDE / max(images[image_id]["width"], images[image_id]["height"])
        for box, kind in labelled:
            if ((box[2] - box[0]) * (box[3] - box[1])) ** 0.5 * scale >= _SMALLEST_EXAMPLE:
                by_kind[kind].append((image_id, box))
    views: dict[int, list[tuple[Box, int, bool]]] = defaultdict(list)
    for kind, examples in sorted(by_kind.items()):
        chance.shuffle(examples)
        for image_id, box in examples[:_EXAMPLES_OF_A_KIND]:
            views[image_id].append((box, kind, False))
            for view in range(1, _VIEWS_OF_A_RARE_BOX if len(examples) < _RARE else 1):
                views[image_id].append((_moved(box, chance), kind, view % 2 == 1))
    return views


def _moved(box: Box, chance: random.Random) -> Box:
    """The detector's boxes are never exact either."""
    width, height = box[2] - box[0], box[3] - box[1]
    shifts = [side * chance.uniform(-0.12, 0.12) for side in (width, height, width, height)]
    return tuple(edge + shift for edge, shift in zip(box, shifts, strict=True))  # type: ignore[return-value]


def _what_is_there(place: Box, labelled: list[tuple[Box, int]], nothing: int) -> int | None:
    """None for a place that shows a good part of a thing: neither the thing nor nothing."""
    if not labelled:
        return nothing
    overlaps = _overlaps(np.array(place), np.array([box for box, _ in labelled]))
    best = int(overlaps.argmax())
    if overlaps[best] >= 0.6:
        return labelled[best][1]
    return nothing if overlaps[best] < 0.35 else None


def _fit(looks: np.ndarray, answers: np.ndarray, labels: tuple[str, ...]) -> Head:
    """Logistic regression where every kind weighs the same, however many examples it has."""
    count = np.bincount(answers, minlength=len(labels) + 1)
    weight = 1 / np.maximum(count, 1)
    weight[-1] *= _NOTHING_COUNTS
    x, y = torch.from_numpy(looks) * 10, torch.from_numpy(answers)
    weights = torch.zeros(looks.shape[1], len(labels) + 1, requires_grad=True)
    bias = torch.zeros(len(labels) + 1, requires_grad=True)
    kinds = torch.tensor(weight / weight.mean(), dtype=torch.float32)
    optimizer = torch.optim.LBFGS([weights, bias], max_iter=300)

    def step() -> torch.Tensor:
        optimizer.zero_grad()
        loss = torch.nn.functional.cross_entropy(x @ weights + bias, y, weight=kinds) + _WEIGHT_DECAY * (weights**2).sum()
        loss.backward()
        return loss

    optimizer.step(step)
    return Head(labels, (weights * 10).detach().numpy(), bias.detach().numpy())


def _describe(patches: np.ndarray) -> np.ndarray:
    """The mean of the patches; those that look like the middle of the crop count most, the edges are mostly table."""
    side = round(patches.shape[1] ** 0.5)
    third = slice(side // 3, side - side // 3)
    middle = patches.reshape(len(patches), side, side, -1)[:, third, third].mean((1, 2))
    weights = np.exp(_FOCUS * np.einsum("npd,nd->np", patches, middle))
    looks = np.einsum("npd,np->nd", patches, weights)
    return looks / np.linalg.norm(looks, axis=1, keepdims=True)


def _read(path: Path) -> np.ndarray:
    with Image.open(path) as photo:
        return np.asarray(photo.convert("RGB"))


def _cut(photo: np.ndarray, box: Box) -> np.ndarray | None:
    height, width = photo.shape[:2]
    left, top, right, bottom = max(0, int(box[0])), max(0, int(box[1])), min(width, int(box[2])), min(height, int(box[3]))
    return photo[top:bottom, left:right] if right > left and bottom > top else None


def _square(crop: np.ndarray) -> np.ndarray:
    picture = Image.fromarray(np.ascontiguousarray(crop)).resize((_EYES_SIDE, _EYES_SIDE), Image.Resampling.BICUBIC)
    return np.asarray(picture, dtype=np.float32).transpose(2, 0, 1)


def _fit_in(photo: np.ndarray) -> tuple[np.ndarray, float]:
    """What the detector takes: the photo at the top left of a grey square, BGR."""
    height, width = photo.shape[:2]
    scale = min(_DETECTOR_SIDE / height, _DETECTOR_SIDE / width)
    size = (max(1, int(width * scale)), max(1, int(height * scale)))
    square = np.full((_DETECTOR_SIDE, _DETECTOR_SIDE, 3), 114, dtype=np.uint8)
    square[: size[1], : size[0]] = np.asarray(Image.fromarray(photo).resize(size, Image.Resampling.BILINEAR))[..., ::-1]
    return square.transpose(2, 0, 1)[None].astype(np.float32), scale


def _overlaps(box: np.ndarray, others: np.ndarray) -> np.ndarray:
    """Intersection over union of one box with each of the others."""
    inner = np.maximum(0, np.minimum(box[2:], others[:, 2:]) - np.maximum(box[:2], others[:, :2])).prod(1)
    area = lambda b: (b[..., 2] - b[..., 0]) * (b[..., 3] - b[..., 1])  # noqa: E731
    return inner / np.maximum(area(box) + area(others) - inner, 1e-9)
