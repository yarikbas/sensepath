"""The worker on a connected computer (the GPU PC or the user's laptop).

It asks the site for work over HTTPS and signs in with the key the site showed when the computer was
connected. So the computer needs no open port, no access to Kafka and no storage keys, and it works
from any network. Photos, reports and the model all pass through the training service.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from copy import copy
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit

import urllib3

from .metrics import evaluation_json
from .ports import BlobCompiler, EpochReport, Metrics, Trainer
from .runner import Job, JobRunner, Outcome

log = logging.getLogger(__name__)

API = "/api/training/computer"
MANIFEST = "manifest"
THIS_COMPUTER = ("localhost", "127.0.0.1", "::1")


class SiteError(Exception):
    """The site refused a request, or stayed unreachable."""


class KeyRefused(SiteError):
    """The key is wrong, or the computer was disconnected on the site."""


class OwnerBlocked(SiteError):
    """The account is blocked on the site. The key is still valid, so wait and retry until it is unblocked."""


class SiteClient:
    """HTTP with the computer's key. Waits out short outages: a lost connection must not cost hours of training."""

    _waits_for_unblock = False

    def __init__(self, url: str, key: str, attempts: int = 8, retry_wait: float = 1.0, block_wait: float = 60.0) -> None:
        parts = urlsplit(url)
        if parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname in THIS_COMPUTER):
            raise ValueError(f"Site__Url must start with https:// (http:// only for this very computer), not '{url}'")
        self._base = url.rstrip("/") + API
        self._headers = {"Authorization": f"Computer {key}"}
        self._attempts = attempts
        self._retry_wait = retry_wait
        self._block_wait = block_wait
        self._http = urllib3.PoolManager(timeout=urllib3.Timeout(connect=10, read=120), retries=False)

    def through_a_block(self) -> SiteClient:
        """The same client for what must not be lost: it waits until a blocked account is unblocked."""
        patient = copy(self)
        patient._waits_for_unblock = True
        return patient

    def get(self, path: str) -> bytes:
        return self._send("GET", path).data

    def is_active(self, job_id: str) -> bool:
        path = f"/jobs/{job_id}"
        try:
            return bool(json.loads(self.get(path))["active"])
        except (ValueError, KeyError, TypeError) as error:
            raise SiteError(f"GET {path}: an answer that makes no sense ({error!r})") from error

    def next_job(self) -> Job | None:
        answer = self.post("/jobs/next")
        if not answer:
            return None
        try:
            data = json.loads(answer)
            return Job(
                job_id=str(data["id"]),
                dataset_id=str(data["datasetId"]),
                bucket="",
                manifest_key=MANIFEST,
                labels=tuple(str(label) for label in data["labels"]),
                epochs=int(data["epochs"]),
                artifact_prefix="",
            )
        except (ValueError, KeyError, TypeError) as error:
            raise SiteError(f"POST /jobs/next: an answer that makes no sense ({error!r})") from error

    def post(self, path: str, body: dict[str, Any] | None = None) -> bytes:
        """The answer's body; empty when the site had nothing to say."""
        # allow_nan=False: NaN is not JSON, the site would refuse the whole report.
        data = json.dumps(body, allow_nan=False).encode() if body is not None else b""
        return self._send("POST", path, data, "application/json").data

    def put_file(self, path: str, file: Path) -> None:
        self._send("PUT", path, file.read_bytes(), "application/octet-stream")

    def _send(self, method: str, path: str, body: bytes | None = None, content_type: str | None = None) -> Any:
        headers = {**self._headers, **({"Content-Type": content_type} if content_type else {})}
        problem = ""
        attempt = 0
        while attempt < self._attempts:
            if attempt:
                time.sleep(min(self._retry_wait * 2 ** (attempt - 1), 60))
            attempt += 1
            try:
                answer = self._http.request(method, self._base + path, body=body, headers=headers)
            except urllib3.exceptions.HTTPError as error:
                problem = f"no connection ({type(error).__name__})"
                continue
            if answer.status < 300:
                return answer
            if answer.status == 401:
                raise KeyRefused("The site does not accept this computer's key. Connect the computer again in the settings.")
            if answer.status == 403:
                if not self._waits_for_unblock:
                    raise OwnerBlocked("This account is blocked on the site; waiting until it is unblocked.")
                log.warning("This account is blocked on the site; the training waits until it is unblocked")
                time.sleep(self._block_wait)
                attempt = 0
                continue
            if answer.status == 404:
                raise FileNotFoundError(path)
            problem = f"HTTP {answer.status} {answer.data[:300].decode(errors='replace')}"
            if answer.status < 500 and answer.status != 429:
                break
        raise SiteError(f"{method} {path}: {problem}")


class _SiteStorage:
    """The job's files. The bucket is the site's business, so it is ignored here."""

    def __init__(self, client: SiteClient, job_id: str) -> None:
        self._client = client
        self._job = f"/jobs/{job_id}"

    def get(self, bucket: str, key: str) -> bytes:
        return self._client.get(f"{self._job}/manifest" if key == MANIFEST else f"{self._job}/photo?key={quote(key, safe='')}")

    def put_file(self, bucket: str, key: str, path: Path, content_type: str) -> None:
        self._client.put_file(f"{self._job}/files/{key}", path)


class _SiteReporter:
    def __init__(self, client: SiteClient) -> None:
        self._client = client

    def started(self, job_id: str, worker: str) -> None:
        """The site marked the job as started when it gave it away."""

    def progress(self, job_id: str, report: EpochReport) -> None:
        body = {"epoch": report.epoch, "epochs": report.epochs, "loss": report.loss, "map50": report.map50}
        self._client.post(f"/jobs/{job_id}/progress", body)

    def succeeded(self, job_id: str, metrics: Metrics, onnx_key: str, blob_key: str) -> None:
        # The site knows where it put the files, so their keys are not sent.
        body = {
            "map50": metrics.map50,
            "map50To95": metrics.map50_95,
            "precision": metrics.precision,
            "recall": metrics.recall,
        }
        evaluation = evaluation_json(metrics.evaluation) if metrics.evaluation else None
        self._client.post(f"/jobs/{job_id}/succeeded", {"metrics": body, "evaluation": evaluation})

    def failed(self, job_id: str, reason: str) -> None:
        self._client.post(f"/jobs/{job_id}/failed", {"reason": reason[:1000]})


class SiteWorker:
    def __init__(
        self,
        client: SiteClient,
        trainer: Trainer,
        compiler: BlobCompiler | None,
        work_root: Path,
        ask_every: float = 5.0,
        state_every: float = 10.0,
    ) -> None:
        self._client = client
        self._trainer = trainer
        self._compiler = compiler
        self._work_root = work_root
        self._ask_every = ask_every
        self._state_every = state_every

    def run_once(self) -> Outcome | None:
        """Takes at most one job. Returns its outcome, or None when the site had none."""
        job = self._client.next_job()
        if job is None:
            return None
        log.info("Training started: job %s, %d epochs", job.job_id, job.epochs)
        cancelled, done = threading.Event(), threading.Event()
        watcher = threading.Thread(target=self._watch, args=(job.job_id, cancelled, done), name="job-state", daemon=True)
        watcher.start()
        client = self._client.through_a_block()
        try:
            runner = JobRunner(
                _SiteStorage(client, job.job_id),
                self._trainer,
                self._compiler,
                _SiteReporter(client),
                artifact_bucket="",
                worker_name="",
                work_root=self._work_root,
                is_cancelled=lambda _job_id: cancelled.is_set(),
            )
            outcome = runner.run(job)
        finally:
            done.set()
            watcher.join()
        log.info("Training %s: job %s", outcome, job.job_id)
        return outcome

    def run_forever(self, stop: threading.Event) -> None:
        reachable = True
        while not stop.is_set():
            try:
                busy = self.run_once() is not None
                if not reachable:
                    log.info("The site answers again")
                reachable = True
            except KeyRefused:
                raise
            except OwnerBlocked as error:
                if reachable:
                    log.warning("%s", error)
                reachable = busy = False
            except (SiteError, FileNotFoundError) as error:
                if reachable:
                    log.warning("The site does not answer, still trying: %s", error)
                reachable = busy = False
            if not busy:
                stop.wait(self._ask_every)

    def _watch(self, job_id: str, cancelled: threading.Event, done: threading.Event) -> None:
        """Shows the site that the computer is alive and notices a cancel, also in the middle of a long epoch."""
        while not done.wait(self._state_every):
            try:
                if not self._client.is_active(job_id):
                    cancelled.set()
                    return
            except (KeyRefused, FileNotFoundError):
                cancelled.set()  # disconnected on the site: nobody waits for this model
                return
            except SiteError as error:
                log.warning("Could not ask about the job: %s", error)
