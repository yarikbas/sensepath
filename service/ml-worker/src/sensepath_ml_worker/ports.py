"""What the job runner needs from the outside world. Adapters live in s3.py, kafka.py, trainers/, blob.py."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from .dataset import PreparedDataset
from .metrics import Evaluation


@dataclass(frozen=True)
class EpochReport:
    epoch: int
    epochs: int
    loss: float
    map50: float


@dataclass(frozen=True)
class Metrics:
    map50: float
    map50_95: float
    precision: float
    recall: float
    #: The counts behind the numbers; None when there were no photos to check the model on.
    evaluation: Evaluation | None = None


@dataclass(frozen=True)
class TrainedModel:
    onnx_path: Path
    metrics: Metrics


class Storage(Protocol):
    def get(self, bucket: str, key: str) -> bytes:
        """Returns the object; raises FileNotFoundError when it does not exist."""

    def put_file(self, bucket: str, key: str, path: Path, content_type: str) -> None: ...


class Trainer(Protocol):
    def train(
        self, dataset: PreparedDataset, epochs: int, work_dir: Path, on_epoch: Callable[[EpochReport], None]
    ) -> TrainedModel:
        """Trains a detector and exports it to ONNX inside ``work_dir``.

        Calls ``on_epoch`` after every epoch; an exception raised there stops training.
        """


class BlobCompiler(Protocol):
    def compile(self, onnx_path: Path, work_dir: Path) -> Path:
        """Compiles ONNX into an OAK (RVC2) .blob."""


class Reporter(Protocol):
    def started(self, job_id: str, worker: str) -> None: ...

    def progress(self, job_id: str, report: EpochReport) -> None: ...

    def succeeded(self, job_id: str, metrics: Metrics, onnx_key: str, blob_key: str) -> None: ...

    def failed(self, job_id: str, reason: str) -> None: ...
