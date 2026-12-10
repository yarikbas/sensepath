"""ONNX -> OAK (RVC2) .blob through Luxonis' blobconverter service (needs the ``oak`` extra and internet)."""

from __future__ import annotations

import shutil
from pathlib import Path


class BlobConverterCompiler:
    def __init__(self, shaves: int = 6) -> None:
        self._shaves = shaves

    def compile(self, onnx_path: Path, work_dir: Path) -> Path:
        import blobconverter

        produced = Path(
            blobconverter.from_onnx(
                model=str(onnx_path),
                data_type="FP16",
                shaves=self._shaves,
                output_dir=str(work_dir / "blobconverter"),
                # YOLOX was trained on 0..255 BGR, which is what the OAK camera gives: no scaling or swap.
                optimizer_params=[],
            )
        )
        blob = work_dir / "model.blob"
        shutil.copyfile(produced, blob)
        return blob
