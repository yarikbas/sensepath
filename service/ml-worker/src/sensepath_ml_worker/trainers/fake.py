"""A trainer that only pretends, for the cluster smoke test and the CI.

It walks through the epochs, reports made-up numbers and writes a placeholder file instead of a
model. It proves the plumbing (Kafka, storage, events, web pages) without a GPU. Never use it to
publish a model: the training service shows the worker name, and the placeholder does not load.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from pathlib import Path

from ..dataset import PreparedDataset
from ..metrics import evaluate
from ..ports import EpochReport, Metrics, TrainedModel

MISSES_EVERY = 5


class FakeTrainer:
    def __init__(self, seconds_per_epoch: float = 0.2) -> None:
        self._delay = seconds_per_epoch

    def train(
        self, dataset: PreparedDataset, epochs: int, work_dir: Path, on_epoch: Callable[[EpochReport], None]
    ) -> TrainedModel:
        for epoch in range(1, epochs + 1):
            time.sleep(self._delay)
            on_epoch(EpochReport(epoch=epoch, epochs=epochs, loss=round(3.0 / epoch, 4), map50=round(0.9 * epoch / epochs, 4)))
        onnx = work_dir / "model.onnx"
        onnx.write_bytes(b"not a real model: produced by the fake trainer for smoke tests\n")
        return TrainedModel(onnx_path=onnx, metrics=_made_up(dataset))


def _made_up(dataset: PreparedDataset) -> Metrics:
    """As if the model had found every true box but each fifth one."""
    truth = json.loads(dataset.val_annotations.read_text())["annotations"]
    seen = [{**t, "score": 0.9} for n, t in enumerate(truth, start=1) if n % MISSES_EVERY]
    result = evaluate(seen, truth, dataset.labels, dataset.val_count, map75=0.7, ap50=[0.9] * len(dataset.labels))
    return Metrics(map50=0.9, map50_95=0.6, precision=result.precision, recall=result.recall, evaluation=result)
