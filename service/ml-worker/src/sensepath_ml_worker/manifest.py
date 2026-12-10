"""Reads the dataset manifest that catalog writes when an admin approves a dataset.

The manifest is JSON (camelCase): classes in label order, photos with their storage keys and
boxes as fractions of the photo size (0..1, top-left corner plus width and height).
"""

from __future__ import annotations

import json
from dataclasses import dataclass


@dataclass(frozen=True)
class Box:
    label: str
    x: float
    y: float
    width: float
    height: float


@dataclass(frozen=True)
class ManifestImage:
    id: str
    key: str
    width: int | None
    height: int | None
    boxes: tuple[Box, ...]


@dataclass(frozen=True)
class Manifest:
    dataset_id: str
    name: str
    labels: tuple[str, ...]
    images: tuple[ManifestImage, ...]


def parse_manifest(raw: bytes) -> Manifest:
    """Parses manifest JSON; raises ValueError when it is not a manifest."""
    try:
        data = json.loads(raw)
        return Manifest(
            dataset_id=str(data["datasetId"]),
            name=str(data.get("name", "")),
            labels=tuple(str(c["key"]) for c in data["classes"]),
            images=tuple(
                ManifestImage(
                    id=str(img["id"]),
                    key=str(img["key"]),
                    width=_optional_int(img.get("width")),
                    height=_optional_int(img.get("height")),
                    boxes=tuple(
                        Box(
                            label=str(b["label"]),
                            x=float(b["x"]),
                            y=float(b["y"]),
                            width=float(b["width"]),
                            height=float(b["height"]),
                        )
                        for b in img.get("boxes", [])
                    ),
                )
                for img in data["images"]
            ),
        )
    except (KeyError, TypeError, ValueError) as error:
        raise ValueError(f"Not a dataset manifest: {error!r}") from error


def _optional_int(value: object) -> int | None:
    return None if value is None else int(value)  # type: ignore[arg-type]
