"""A trainer that only pretends, for the cluster smoke test and the CI.

It walks through the epochs, reports made-up numbers and writes a placeholder file instead of a
model. It proves the plumbing (Kafka, storage, events, web pages) without a GPU. The placeholder does
not load on a device, so the numbers are below what the training service needs to publish a model.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from pathlib import Path

from ..dataset import PreparedDataset
from ..metrics import evaluate
from ..ports import EpochReport, Metrics, TrainedModel

SEES_EVERY = 3
QUALITY = 0.3


class FakeTrainer:
    def __init__(self, seconds_per_epoch: float = 0.2) -> None:
        self._delay = seconds_per_epoch

    def train(
        self, dataset: PreparedDataset, epochs: int, work_dir: Path, on_epoch: Callable[[EpochReport], None]
    ) -> TrainedModel:
        for epoch in range(1, epochs + 1):
            time.sleep(self._delay)
            on_epoch(
                EpochReport(epoch=epoch, epochs=epochs, loss=round(3.0 / epoch, 4), map50=round(QUALITY * epoch / epochs, 4))
            )
        onnx = work_dir / "model.onnx"
        onnx.write_bytes(_placeholder(b"not a real model: produced by the fake trainer for smoke tests"))
        return TrainedModel(onnx_path=onnx, metrics=_made_up(dataset))


def _made_up(dataset: PreparedDataset) -> Metrics:
    """As if the model had found each third true box: too few for the site to let such a "model" out to people."""
    truth = json.loads(dataset.val_annotations.read_text())["annotations"]
    seen = [{**t, "score": 0.9} for n, t in enumerate(truth, start=1) if n % SEES_EVERY == 0]
    result = evaluate(seen, truth, dataset.labels, dataset.val_count, map75=QUALITY / 2, ap50=[QUALITY] * len(dataset.labels))
    return Metrics(map50=QUALITY, map50_95=QUALITY / 2, precision=result.precision, recall=result.recall, evaluation=result)


def _placeholder(name: bytes) -> bytes:
    """An ONNX file with an empty graph of this name: the site takes only what looks like a model."""
    graph = b"\x12" + bytes([len(name)]) + name  # GraphProto.name
    return b"\x08\x08\x3a" + bytes([len(graph)]) + graph  # ModelProto.ir_version, ModelProto.graph
