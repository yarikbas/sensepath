import uuid
from datetime import UTC, datetime

from google.protobuf.any_pb2 import Any
from google.protobuf.timestamp_pb2 import Timestamp
from sensepath.common.v1.envelope_pb2 import EventEnvelope
from sensepath.devices.v1.events_pb2 import PackagedModel, PackageRequested
from sensepath.packager.v1.events_pb2 import PackageBuilt, PackageFailed

from sensepath_packager.builder import Built, Failed
from sensepath_packager.events import RESULT_TOPIC, decode_request, result_message

TRACEPARENT = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"


def envelope(message, event_id: str | None = None, traceparent: str = "") -> bytes:
    payload = Any()
    payload.Pack(message)
    stamp = Timestamp()
    stamp.GetCurrentTime()
    return EventEnvelope(
        event_id=event_id or str(uuid.uuid4()),
        event_type=message.DESCRIPTOR.full_name,
        aggregate_id="a",
        occurred_at=stamp,
        traceparent=traceparent,
        payload=payload,
    ).SerializeToString()


def requested(package_id: str = "p1", blob_key: str = "jobs/j1/model.blob") -> PackageRequested:
    return PackageRequested(
        package_id=package_id,
        owner_id="o1",
        model=PackagedModel(
            model_id="m1",
            version=2,
            labels=["keys", "uah-500"],
            bucket="training-artifacts",
            onnx_key="jobs/j1/model.onnx",
            blob_key=blob_key,
            class_names={"keys": "Ключі"},
        ),
        config_json='{"language":"uk"}',
        config_version=7,
        requested_at=Timestamp(seconds=1_797_940_800),
    )


def test_a_package_request_is_decoded():
    request = decode_request(envelope(requested()))

    assert request is not None
    assert request.package_id == "p1"
    assert request.owner_id == "o1"
    assert request.model_id == "m1"
    assert request.model_version == 2
    assert request.labels == ("keys", "uah-500")
    assert request.bucket == "training-artifacts"
    assert request.onnx_key == "jobs/j1/model.onnx"
    assert request.blob_key == "jobs/j1/model.blob"
    assert request.config_json == '{"language":"uk"}'
    assert request.config_version == 7
    assert request.class_names == {"keys": "Ключі"}
    assert request.requested_at == datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


def test_other_events_and_garbage_are_ignored():
    assert decode_request(envelope(PackageFailed(package_id="p1"))) is None
    assert decode_request(b"\xff\xfe not protobuf") is None


def test_built_becomes_package_built_with_the_same_trace():
    built = Built(bucket="device-packages", key="packages/p1.zip", size_bytes=123, sha256="ab" * 32, key_id="k1")

    message = result_message("p1", built, TRACEPARENT)

    env = EventEnvelope.FromString(message.value)
    event = PackageBuilt()
    assert env.payload.Unpack(event)
    assert env.event_type == "sensepath.packager.v1.PackageBuilt"
    assert env.aggregate_id == "p1"
    assert env.traceparent == TRACEPARENT
    assert (event.package_id, event.bucket, event.key, event.size_bytes, event.sha256, event.key_id) == (
        "p1",
        "device-packages",
        "packages/p1.zip",
        123,
        "ab" * 32,
        "k1",
    )
    assert event.built_at.seconds > 0
    assert message.key == "p1"
    assert ("event-type", env.event_type) in message.headers
    assert ("traceparent", TRACEPARENT) in message.headers
    assert RESULT_TOPIC == "packager.package-events"


def test_failed_becomes_package_failed_with_a_short_reason():
    message = result_message("p1", Failed("x" * 5000), "")

    env = EventEnvelope.FromString(message.value)
    event = PackageFailed()
    assert env.payload.Unpack(event)
    assert event.package_id == "p1"
    assert len(event.reason) == 1000
    assert all(name != "traceparent" for name, _ in message.headers)


def test_a_resent_result_keeps_its_event_id():
    built = Built(bucket="b", key="k", size_bytes=1, sha256="s", key_id="k1")

    first, again = result_message("p1", built, ""), result_message("p1", built, "")

    assert EventEnvelope.FromString(first.value).event_id == EventEnvelope.FromString(again.value).event_id
    assert (
        EventEnvelope.FromString(first.value).event_id != EventEnvelope.FromString(result_message("p2", built, "").value).event_id
    )


def test_personal_items_are_decoded():
    from sensepath.devices.v1.events_pb2 import PersonalItem as PersonalItemMessage

    message = requested()
    message.personal_items.append(
        PersonalItemMessage(item_id="i1", name="мої ключі", class_key="keys", bucket="datasets", photo_keys=["a.jpg", "b.jpg"])
    )
    request = decode_request(envelope(message))

    assert request is not None
    (item,) = request.personal_items
    assert (item.item_id, item.name, item.class_key, item.bucket) == ("i1", "мої ключі", "keys", "datasets")
    assert item.photo_keys == ("a.jpg", "b.jpg")
