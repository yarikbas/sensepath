from google.protobuf.any_pb2 import Any
from sensepath.common.v1.envelope_pb2 import EventEnvelope
from sensepath.training.v1.events_pb2 import (
    TrainingCancelled,
    TrainingFailed,
    TrainingProgress,
    TrainingRequested,
    TrainingSucceeded,
)

from sensepath_ml_worker.events import EventFactory, OutgoingMessage, decode_request
from sensepath_ml_worker.metrics import ClassQuality, Confusion, Evaluation, ThresholdPoint
from sensepath_ml_worker.ports import EpochReport, Metrics
from sensepath_ml_worker.runner import Job


def envelope(message, event_id="e1", traceparent="") -> bytes:
    payload = Any()
    payload.Pack(message)
    return EventEnvelope(
        event_id=event_id,
        event_type=message.DESCRIPTOR.full_name,
        aggregate_id="j1",
        traceparent=traceparent,
        payload=payload,
    ).SerializeToString()


def test_training_request_becomes_a_job():
    request = TrainingRequested(
        job_id="j1",
        dataset_id="d1",
        bucket="catalog-images",
        manifest_key="exports/d1/manifest.json",
        labels=["uah-100", "uah-500"],
        epochs=30,
        artifact_prefix="jobs/j1/",
    )

    decoded = decode_request(envelope(request))

    assert decoded == Job("j1", "d1", "catalog-images", "exports/d1/manifest.json", ("uah-100", "uah-500"), 30, "jobs/j1/")


def test_cancel_is_decoded_as_the_job_id():
    assert decode_request(envelope(TrainingCancelled(job_id="j9"))) == "j9"


def test_other_or_broken_messages_are_ignored():
    assert decode_request(envelope(TrainingFailed(job_id="x"))) is None
    assert decode_request(b"not protobuf \xff") is None


def test_outgoing_events_are_enveloped_with_type_key_and_headers():
    events = EventFactory(attempt="a1", traceparent="00-abc-def-01")

    msg = events.progress("j1", EpochReport(epoch=2, epochs=10, loss=0.5, map50=0.3))

    assert msg.key == "j1"
    env = EventEnvelope.FromString(msg.value)
    assert env.event_type == "sensepath.training.v1.TrainingProgress"
    assert env.aggregate_id == "j1"
    assert env.traceparent == "00-abc-def-01"
    progress = TrainingProgress()
    env.payload.Unpack(progress)
    assert (progress.epoch, progress.epochs, progress.map50) == (2, 10, 0.3)
    assert dict(msg.headers)["event-type"] == env.event_type
    assert dict(msg.headers)["event-id"] == env.event_id


def event_id_of(message: OutgoingMessage) -> str:
    return EventEnvelope.FromString(message.value).event_id


def test_event_ids_are_stable_for_a_retry_and_unique_per_step():
    a = EventFactory(attempt="a1")
    first = a.progress("j1", EpochReport(1, 10, 1.0, 0.1))

    assert event_id_of(first) == event_id_of(a.progress("j1", EpochReport(1, 10, 1.0, 0.1)))
    assert event_id_of(first) != event_id_of(a.progress("j1", EpochReport(2, 10, 1.0, 0.1)))
    assert event_id_of(first) != event_id_of(a.progress("j1", EpochReport(1, 10, 1.0, 0.1), run=2))
    assert event_id_of(first) != event_id_of(EventFactory(attempt="a2").progress("j1", EpochReport(1, 10, 1.0, 0.1)))


def test_success_carries_metrics_and_keys():
    msg = EventFactory(attempt="a1").succeeded("j1", Metrics(0.8, 0.5, 0.9, 0.7), "jobs/j1/model.onnx", "")

    done = TrainingSucceeded()
    EventEnvelope.FromString(msg.value).payload.Unpack(done)
    assert done.metrics.map50 == 0.8 and done.metrics.recall == 0.7
    assert (done.onnx_key, done.blob_key) == ("jobs/j1/model.onnx", "")
    assert not done.HasField("evaluation")


def test_success_carries_the_counts_behind_the_metrics():
    evaluation = Evaluation(
        threshold=0.5,
        photos=8,
        map75=0.4,
        classes=(ClassQuality("uah-100", objects=5, found=4, named=6, ap50=0.7),),
        curve=(ThresholdPoint(0.5, 4, 6),),
        confusions=(Confusion("uah-100", "uah-500", 1),),
    )

    msg = EventFactory(attempt="a1").succeeded("j1", Metrics(0.8, 0.5, 0.67, 0.8, evaluation), "m.onnx", "")

    done = TrainingSucceeded()
    EventEnvelope.FromString(msg.value).payload.Unpack(done)
    sent = done.evaluation
    assert (sent.threshold, sent.photos, sent.map75) == (0.5, 8, 0.4)
    (quality,), (point,), (confusion,) = sent.classes, sent.curve, sent.confusions
    assert (quality.label, quality.objects, quality.found, quality.named, quality.ap50) == ("uah-100", 5, 4, 6, 0.7)
    assert (point.threshold, point.found, point.named) == (0.5, 4, 6)
    assert (confusion.label, confusion.named_as, confusion.count) == ("uah-100", "uah-500", 1)
