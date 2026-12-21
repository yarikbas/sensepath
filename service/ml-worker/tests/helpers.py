"""Shared test data: a manifest like catalog writes and tiny JPEG photos."""

import io
import json

from PIL import Image

LABELS = ["uah-100", "uah-500"]


def jpeg(width: int = 64, height: int = 48, color: tuple[int, int, int] = (200, 30, 30)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (width, height), color).save(out, "JPEG")
    return out.getvalue()


def manifest(images: int = 5, with_sizes: bool = True) -> dict:
    return {
        "datasetId": "d1",
        "name": "Гроші",
        "classes": [{"key": "uah-100", "name": "100 гривень"}, {"key": "uah-500", "name": "500 гривень"}],
        "images": [
            {
                "id": f"00000000-0000-0000-0000-00000000000{i}",
                "key": f"datasets/d1/{i}.clean",
                "width": 64 if with_sizes else None,
                "height": 48 if with_sizes else None,
                "boxes": [{"label": LABELS[i % 2], "x": 0.25, "y": 0.5, "width": 0.5, "height": 0.25}],
            }
            for i in range(images)
        ],
    }


def manifest_bytes(**kwargs) -> bytes:
    return json.dumps(manifest(**kwargs)).encode()
