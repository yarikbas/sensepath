"""Protobuf contracts on the wire: requests from devices in, results out.

Every Kafka value is a ``sensepath.common.v1.EventEnvelope`` with the event packed in ``payload``,
the same envelope the .NET outbox, the Rust media service and ml-worker use.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC

from google.protobuf.any_pb2 import Any
from google.protobuf.message import DecodeError, Message
from google.protobuf.timestamp_pb2 import Timestamp
from sensepath.common.v1.envelope_pb2 import EventEnvelope
from sensepath.devices.v1.events_pb2 import PackageRequested
from sensepath.packager.v1.events_pb2 import PackageBuilt, PackageFailed

from .builder import Built, Failed
from .package import PackageRequest, PersonalItem

REQUEST_TOPIC = "devices.package-requested"
RESULT_TOPIC = "packager.package-events"

# Namespace for result event ids (UUIDv5): a rebuilt package keeps its event id and the inbox drops the copy.
EVENT_NAMESPACE = uuid.UUID("6b0e7a52-3c1d-4f8e-9a27-5d4c3b2a1f09")


@dataclass(frozen=True)
class OutgoingMessage:
    key: str
    value: bytes
    headers: list[tuple[str, str]]


def decode_request(value: bytes) -> PackageRequest | None:
    try:
        envelope = EventEnvelope.FromString(value)
    except DecodeError:
        return None
    if envelope.event_type != PackageRequested.DESCRIPTOR.full_name:
        return None
    event = PackageRequested()
    if not envelope.payload.Unpack(event):
        return None
    return PackageRequest(
        package_id=event.package_id,
        owner_id=event.owner_id,
        model_id=event.model.model_id,
        model_version=event.model.version,
        labels=tuple(event.model.labels),
        bucket=event.model.bucket,
        onnx_key=event.model.onnx_key,
        blob_key=event.model.blob_key,
        config_json=event.config_json,
        config_version=event.config_version,
        requested_at=event.requested_at.ToDatetime(tzinfo=UTC),
        class_names=dict(event.model.class_names),
        personal_items=tuple(
            PersonalItem(i.item_id, i.name, i.class_key, i.bucket, tuple(i.photo_keys)) for i in event.personal_items
        ),
    )


def traceparent_of(value: bytes) -> str:
    try:
        return EventEnvelope.FromString(value).traceparent
    except DecodeError:
        return ""


def result_message(package_id: str, result: Built | Failed, traceparent: str) -> OutgoingMessage:
    if isinstance(result, Built):
        event: Message = PackageBuilt(
            package_id=package_id,
            bucket=result.bucket,
            key=result.key,
            size_bytes=result.size_bytes,
            sha256=result.sha256,
            key_id=result.key_id,
            built_at=_now(),
        )
        step = "built"
    else:
        event = PackageFailed(package_id=package_id, reason=result.reason[:1000], failed_at=_now())
        step = "failed"
    event_type = event.DESCRIPTOR.full_name
    event_id = str(uuid.uuid5(EVENT_NAMESPACE, f"{package_id}/{step}"))
    payload = Any()
    payload.Pack(event)
    envelope = EventEnvelope(
        event_id=event_id,
        event_type=event_type,
        aggregate_id=package_id,
        occurred_at=_now(),
        traceparent=traceparent,
        payload=payload,
    )
    headers = [("event-id", event_id), ("event-type", event_type), ("content-type", "application/x-protobuf")]
    if traceparent:
        headers.append(("traceparent", traceparent))
    return OutgoingMessage(key=package_id, value=envelope.SerializeToString(), headers=headers)


def _now() -> Timestamp:
    stamp = Timestamp()
    stamp.GetCurrentTime()
    return stamp
