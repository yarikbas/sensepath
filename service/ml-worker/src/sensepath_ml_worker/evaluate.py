"""Measures the model that comes with a release and writes the result into its ``model.json``.

    uv run --extra train python -m sensepath_ml_worker.evaluate ../training/starter ../catalog/starter

Takes the photos of the ready-made dataset that a training keeps for validation, so the numbers are honest
only when the model was not trained on them. Needs the ``train`` extra (see README).
"""

from __future__ import annotations

import argparse
import json
import tempfile
from pathlib import Path

from .dataset import prepare_coco
from .manifest import Manifest, parse_manifest
from .metrics import evaluation_json


def starter_manifest(folder: Path) -> Manifest:
    """``starter.json`` as the manifest that catalog makes of it: classes sorted by key."""
    data = json.loads((folder / "starter.json").read_text(encoding="utf-8"))
    return parse_manifest(
        json.dumps(
            {
                "datasetId": data["id"],
                "name": data["name"],
                "classes": sorted(data["classes"], key=lambda c: c["key"]),
                "images": [{"id": p["id"], "key": p["file"], "boxes": p["boxes"]} for p in data["photos"]],
            }
        ).encode()
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Measures model.onnx on the validation photos of the ready-made dataset")
    parser.add_argument("model", type=Path, help="folder with model.onnx and model.json")
    parser.add_argument("dataset", type=Path, help="folder with starter.json and photos/")
    args = parser.parse_args()

    from .trainers.yolox_trainer import evaluate_onnx  # PyTorch: only when it is really needed

    manifest = starter_manifest(args.dataset)
    description = args.model / "model.json"
    model = json.loads(description.read_text(encoding="utf-8"))
    if tuple(model["labels"]) != manifest.labels:
        raise SystemExit("The model was made for other classes than the dataset has")

    with tempfile.TemporaryDirectory() as work:
        dataset = prepare_coco(manifest, lambda file: (args.dataset / "photos" / file).read_bytes(), Path(work))
        metrics = evaluate_onnx(args.model / "model.onnx", dataset)
    model |= {
        "map50": metrics.map50,
        "map50To95": metrics.map50_95,
        "precision": metrics.precision,
        "recall": metrics.recall,
        "evaluation": evaluation_json(metrics.evaluation) if metrics.evaluation else None,
    }
    description.write_text(json.dumps(_rounded(model), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _rounded(value: object) -> object:
    match value:
        case float():
            return round(value, 4)
        case dict():
            return {k: _rounded(v) for k, v in value.items()}
        case list() | tuple():
            return [_rounded(v) for v in value]
    return value


if __name__ == "__main__":
    main()
