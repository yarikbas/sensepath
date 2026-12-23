"""Protobuf contracts on the wire: requests in (training.job-requests), reports out (training.worker-events).

Every Kafka value is a ``sensepath.common.v1.EventEnvelope`` with the event packed in ``payload``,
the same envelope the .NET outbox and the Rust media service use.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from google.protobuf.any_pb2 import Any
from google.protobuf.message import DecodeError, Message
from google.protobuf.timestamp_pb2 import Timestamp
from sensepath.common.v1.envelope_pb2 import EventEnvelope
from sensepath.training.v1.events_pb2 import (
    ClassQuality,
    Confusion,
    ModelEvaluation,
    ModelMetrics,
    ThresholdPoint,
    TrainingCancelled,
    TrainingFailed,
    TrainingProgress,
    TrainingRequested,
    TrainingStarted,
    TrainingSucceeded,
)

from .metrics import Evaluation
from .ports import EpochReport, Metrics
from .runner import Job

REQUEST_TOPIC = "training.job-requests"
REPORT_TOPIC = "training.worker-events"

# Namespace for worker event ids (UUIDv5), so a resent report keeps its id and the inbox drops the copy.
EVENT_NAMESPACE = uuid.UUID("a3e7c1d4-5b9f-4e2a-8c6d-0f1b2e3a4c5d")


@dataclass(frozen=True)
class OutgoingMessage:
    key: str
    value: bytes
    headers: list[tuple[str, str]]


def decode_request(value: bytes) -> Job | str | None:
    """A training request becomes a Job, a cancel becomes the job id, anything else is None."""
    try:
        envelope = EventEnvelope.FromString(value)
    except DecodeError:
        return None
    if envelope.event_type == TrainingRequested.DESCRIPTOR.full_name:
        request = TrainingRequested()
        if not envelope.payload.Unpack(request):
            return None
        return Job(
            job_id=request.job_id,
            dataset_id=request.dataset_id,
            bucket=request.bucket,
            manifest_key=request.manifest_key,
            labels=tuple(request.labels),
            epochs=request.epochs,
            artifact_prefix=request.artifact_prefix,
        )
    if envelope.event_type == TrainingCancelled.DESCRIPTOR.full_name:
        cancelled = TrainingCancelled()
        return cancelled.job_id if envelope.payload.Unpack(cancelled) else None
    return None


def traceparent_of(value: bytes) -> str:
    try:
        return EventEnvelope.FromString(value).traceparent
    except DecodeError:
        return ""


class EventFactory:
    """Builds report events for one attempt at a job.

    ``attempt`` is new every time a worker picks the job up, so a job that is run again after a
    crash produces new events, while a resend within one attempt keeps the same ids.
    """

    def __init__(self, attempt: str, traceparent: str = "") -> None:
        self._attempt = attempt
        self._traceparent = traceparent

    def started(self, job_id: str, worker: str) -> OutgoingMessage:
        return self._wrap(job_id, "started", TrainingStarted(job_id=job_id, worker=worker, started_at=_now()))

    def progress(self, job_id: str, report: EpochReport) -> OutgoingMessage:
        event = TrainingProgress(
            job_id=job_id,
            epoch=report.epoch,
            epochs=report.epochs,
            loss=report.loss,
            map50=report.map50,
            reported_at=_now(),
        )
        return self._wrap(job_id, f"progress/{report.epoch}", event)

    def succeeded(self, job_id: str, metrics: Metrics, onnx_key: str, blob_key: str) -> OutgoingMessage:
        event = TrainingSucceeded(
            job_id=job_id,
            metrics=ModelMetrics(
                map50=metrics.map50,
                map50_95=metrics.map50_95,
                precision=metrics.precision,
                recall=metrics.recall,
            ),
            onnx_key=onnx_key,
            blob_key=blob_key,
            finished_at=_now(),
            evaluation=_evaluation(metrics.evaluation) if metrics.evaluation else None,
        )
        return self._wrap(job_id, "succeeded", event)

    def failed(self, job_id: str, reason: str) -> OutgoingMessage:
        return self._wrap(job_id, "failed", TrainingFailed(job_id=job_id, reason=reason[:1000], failed_at=_now()))

    @staticmethod
    def event_id_of(message: OutgoingMessage) -> str:
        return EventEnvelope.FromString(message.value).event_id

    def _wrap(self, job_id: str, step: str, event: Message) -> OutgoingMessage:
        event_type = event.DESCRIPTOR.full_name
        event_id = str(uuid.uuid5(EVENT_NAMESPACE, f"{job_id}/{self._attempt}/{step}"))
        payload = Any()
        payload.Pack(event)
        envelope = EventEnvelope(
            event_id=event_id,
            event_type=event_type,
            aggregate_id=job_id,
            occurred_at=_now(),
            traceparent=self._traceparent,
            payload=payload,
        )
        headers = [("event-id", event_id), ("event-type", event_type), ("content-type", "application/x-protobuf")]
        if self._traceparent:
            headers.append(("traceparent", self._traceparent))
        return OutgoingMessage(key=job_id, value=envelope.SerializeToString(), headers=headers)


def _evaluation(e: Evaluation) -> ModelEvaluation:
    return ModelEvaluation(
        threshold=e.threshold,
        photos=e.photos,
        map75=e.map75,
        classes=[ClassQuality(**vars(c)) for c in e.classes],
        curve=[ThresholdPoint(**vars(p)) for p in e.curve],
        confusions=[Confusion(**vars(c)) for c in e.confusions],
    )


def _now() -> Timestamp:
    stamp = Timestamp()
    stamp.GetCurrentTime()
    return stamp
