"""Runs one training job from start to end: data in, model out, progress reported on the way."""

from __future__ import annotations

import json
import logging
import shutil
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from .dataset import prepare_coco
from .manifest import parse_manifest
from .ports import BlobCompiler, EpochReport, Reporter, Storage, Trainer

log = logging.getLogger(__name__)

Outcome = Literal["succeeded", "failed", "cancelled", "stopped"]


@dataclass(frozen=True)
class Job:
    job_id: str
    dataset_id: str
    bucket: str
    manifest_key: str
    labels: tuple[str, ...]
    epochs: int
    artifact_prefix: str


class JobCancelled(Exception):
    """Raised from the epoch callback to stop a trainer when the job was cancelled."""


class JobFailure(Exception):
    """A failure that the site can explain to the owner of the dataset: ``code`` is one of its FailureCodes."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class JobRunner:
    def __init__(
        self,
        storage: Storage,
        trainer: Trainer,
        compiler: BlobCompiler | None,
        reporter: Reporter,
        artifact_bucket: str,
        worker_name: str,
        work_root: Path,
        is_cancelled: Callable[[str], bool],
    ) -> None:
        self._storage = storage
        self._trainer = trainer
        self._compiler = compiler
        self._reporter = reporter
        self._artifact_bucket = artifact_bucket
        self._worker = worker_name
        self._work_root = work_root
        self._is_cancelled = is_cancelled

    def run(self, job: Job) -> Outcome:
        if self._is_cancelled(job.job_id):
            log.info("Job %s was cancelled before it started", job.job_id)
            return "cancelled"

        self._reporter.started(job.job_id, self._worker)
        work = self._work_root / job.job_id
        work.mkdir(parents=True, exist_ok=True)
        try:
            self._train(job, work)
            return "succeeded"
        except JobCancelled:
            log.info("Job %s cancelled during training", job.job_id)
            return "cancelled"
        except JobFailure as failure:
            log.warning("Job %s failed: %s", job.job_id, failure.code)
            self._reporter.failed(job.job_id, failure.code)
            return "failed"
        except Exception as error:  # noqa: BLE001 - every failure is reported to the training service
            log.exception("Job %s failed", job.job_id)
            self._reporter.failed(job.job_id, f"{type(error).__name__}: {error}")
            return "failed"
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def _train(self, job: Job, work: Path) -> None:
        manifest = parse_manifest(self._storage.get(job.bucket, job.manifest_key))
        if manifest.labels != tuple(job.labels):
            raise ValueError(f"The dataset's labels {list(manifest.labels)} differ from the job's labels {list(job.labels)}")

        dataset = prepare_coco(manifest, lambda key: self._storage.get(job.bucket, key), work / "data")
        log.info("Job %s: %d training and %d validation photos", job.job_id, dataset.train_count, dataset.val_count)

        if dataset.val_count == 0:
            raise JobFailure("TooFewPhotos")  # nothing to check the model on: nobody would know how good it is

        if dataset.lost_labels:
            log.warning("Job %s: no photo left of %s", job.job_id, ", ".join(dataset.lost_labels))
            raise JobFailure("PhotosMissing")

        def on_epoch(report: EpochReport) -> None:
            if self._is_cancelled(job.job_id):
                raise JobCancelled(job.job_id)
            self._reporter.progress(job.job_id, report)

        model = self._trainer.train(dataset, job.epochs, work, on_epoch)
        if self._is_cancelled(job.job_id):
            raise JobCancelled(job.job_id)

        onnx_key = f"{job.artifact_prefix}model.onnx"
        self._storage.put_file(self._artifact_bucket, onnx_key, model.onnx_path, "application/octet-stream")
        labels = work / "labels.json"
        labels.write_text(json.dumps(list(job.labels), ensure_ascii=False))
        self._storage.put_file(self._artifact_bucket, f"{job.artifact_prefix}labels.json", labels, "application/json")
        blob_key = self._compile_blob(job, model.onnx_path, work)
        self._reporter.succeeded(job.job_id, model.metrics, onnx_key, blob_key)

    def _compile_blob(self, job: Job, onnx_path: Path, work: Path) -> str:
        """The .blob is a bonus: without it the model is still usable (the device can compile ONNX)."""
        if self._compiler is None:
            return ""
        try:
            blob = self._compiler.compile(onnx_path, work)
        except Exception:  # noqa: BLE001
            log.warning("Job %s: could not compile an OAK blob; publishing ONNX only", job.job_id, exc_info=True)
            return ""
        key = f"{job.artifact_prefix}model.blob"
        self._storage.put_file(self._artifact_bucket, key, blob, "application/octet-stream")
        return key
