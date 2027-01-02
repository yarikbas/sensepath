"""Turns a manifest plus its photos into a COCO-format folder that detector trainers read.

Layout (what YOLOX's COCODataset expects):
    root/annotations/train.json, root/annotations/val.json
    root/train2017/<image id>.jpg, root/val2017/<image id>.jpg
Category ids are 0..n-1 in label order, so the model's class index equals the label index.
"""

from __future__ import annotations

import hashlib
import io
import json
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from .manifest import Manifest

VALIDATION_SHARE = 0.2


@dataclass(frozen=True)
class PreparedDataset:
    root: Path
    labels: tuple[str, ...]
    train_count: int
    val_count: int
    #: Classes that had boxes in the manifest and have no photo left: a model would promise what it has never seen.
    lost_labels: tuple[str, ...] = ()

    @property
    def train_annotations(self) -> Path:
        return self.root / "annotations" / "train.json"

    @property
    def val_annotations(self) -> Path:
        return self.root / "annotations" / "val.json"


def validation_ids(ids: Iterable[str]) -> set[str]:
    """Picks about a fifth of the photos for validation.

    The choice depends only on the ids (ordered by a hash), so the same dataset always gets the
    same split. With two or more photos both sides get at least one.
    """
    unique = sorted(set(ids), key=lambda i: hashlib.sha256(i.encode()).hexdigest())
    if len(unique) < 2:
        return set()
    count = min(max(round(len(unique) * VALIDATION_SHARE), 1), len(unique) - 1)
    return set(unique[:count])


def prepare_coco(manifest: Manifest, fetch: Callable[[str], bytes], root: Path) -> PreparedDataset:
    """Downloads every photo through ``fetch(key)`` and writes the COCO files under ``root``.

    The manifest may be older than the photos: a person can take a photo out of the dataset while
    the training waits. Such a photo (``FileNotFoundError``) is left out, and so are its boxes.
    """
    index = {label: i for i, label in enumerate(manifest.labels)}
    for image in manifest.images:
        for box in image.boxes:
            if box.label not in index:
                raise ValueError(f"Photo {image.id} has a box labelled '{box.label}', which is not a class of the dataset")

    downloads = root / "downloads"
    downloads.mkdir(parents=True, exist_ok=True)
    sizes: dict[str, tuple[int, int]] = {}
    for image in manifest.images:
        try:
            data = fetch(image.key)
        except FileNotFoundError:
            continue
        sizes[image.id] = _save_jpeg(data, downloads / f"{image.id}.jpg")
    if not sizes:
        raise ValueError("None of the photos of the dataset exists any more")

    val = validation_ids(sizes)
    categories = [{"id": i, "name": label, "supercategory": "object"} for i, label in enumerate(manifest.labels)]
    splits = {name: {"images": [], "annotations": [], "categories": categories} for name in ("train", "val")}
    (root / "annotations").mkdir(parents=True, exist_ok=True)
    for folder in ("train2017", "val2017"):
        (root / folder).mkdir(parents=True, exist_ok=True)

    annotation_id = 0
    present = (image for image in manifest.images if image.id in sizes)
    for number, image in enumerate(present, start=1):
        split = "val" if image.id in val else "train"
        file_name = f"{image.id}.jpg"
        (downloads / file_name).replace(root / f"{split}2017" / file_name)
        width, height = sizes[image.id]
        width, height = image.width or width, image.height or height
        coco = splits[split]
        coco["images"].append({"id": number, "file_name": file_name, "width": width, "height": height})
        for box in image.boxes:
            annotation_id += 1
            w, h = box.width * width, box.height * height
            coco["annotations"].append(
                {
                    "id": annotation_id,
                    "image_id": number,
                    "category_id": index[box.label],
                    "bbox": [box.x * width, box.y * height, w, h],
                    "area": w * h,
                    "iscrowd": 0,
                }
            )

    downloads.rmdir()
    for name, coco in splits.items():
        (root / "annotations" / f"{name}.json").write_text(json.dumps(coco))
    wanted = {box.label for image in manifest.images for box in image.boxes}
    left = {box.label for image in manifest.images if image.id in sizes for box in image.boxes}
    return PreparedDataset(
        root=root,
        labels=manifest.labels,
        train_count=len(splits["train"]["images"]),
        val_count=len(splits["val"]["images"]),
        lost_labels=tuple(label for label in manifest.labels if label in wanted - left),
    )


def _save_jpeg(data: bytes, path: Path) -> tuple[int, int]:
    """Saves the photo as RGB JPEG (trainers read JPEG) and returns its size."""
    with Image.open(io.BytesIO(data)) as photo:
        photo.convert("RGB").save(path, "JPEG", quality=95)
        return photo.size
