"""The real loop: a request on Kafka, photos in SeaweedFS, reports back on Kafka. Needs Docker."""

import socket
import threading
import time
import uuid

import pytest
from confluent_kafka import Consumer, Producer
from confluent_kafka.admin import AdminClient, NewTopic
from helpers import LABELS, jpeg, manifest_bytes
from sensepath.common.v1.envelope_pb2 import EventEnvelope
from sensepath.training.v1.events_pb2 import TrainingCancelled, TrainingRequested, TrainingSucceeded
from test_events import envelope
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

from sensepath_ml_worker.events import REPORT_TOPIC, REQUEST_TOPIC
from sensepath_ml_worker.kafka import CancelWatcher, KafkaWorker
from sensepath_ml_worker.runner import JobRunner
from sensepath_ml_worker.s3 import S3Storage
from sensepath_ml_worker.trainers.fake import FakeTrainer

pytestmark = pytest.mark.integration

ACCESS, SECRET = "ml-worker-test", "ml-worker-test-secret"
TRACEPARENT = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def kafka():
    # The host port must equal the advertised one, so pick it first and use it on both sides.
    port = free_port()
    container = (
        DockerContainer("apache/kafka:4.3.2")
        .with_bind_ports(port, port)
        .with_env("KAFKA_NODE_ID", "1")
        .with_env("KAFKA_PROCESS_ROLES", "broker,controller")
        .with_env("KAFKA_LISTENERS", f"PLAINTEXT://:{port},CONTROLLER://:9093")
        .with_env("KAFKA_ADVERTISED_LISTENERS", f"PLAINTEXT://localhost:{port}")
        .with_env("KAFKA_CONTROLLER_LISTENER_NAMES", "CONTROLLER")
        .with_env("KAFKA_LISTENER_SECURITY_PROTOCOL_MAP", "CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT")
        .with_env("KAFKA_CONTROLLER_QUORUM_VOTERS", "1@localhost:9093")
        .with_env("KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR", "1")
        .with_env("KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR", "1")
        .with_env("KAFKA_TRANSACTION_STATE_LOG_MIN_ISR", "1")
        .with_env("KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS", "0")
        .waiting_for(LogMessageWaitStrategy("Kafka Server started").with_startup_timeout(120))
    )
    with container:
        brokers = f"localhost:{port}"
        admin = AdminClient({"bootstrap.servers": brokers})
        for future in admin.create_topics([NewTopic(t, 1, 1) for t in (REQUEST_TOPIC, REPORT_TOPIC)]).values():
            future.result(30)
        yield brokers


@pytest.fixture(scope="module")
def storage():
    container = (
        DockerContainer("chrislusf/seaweedfs:4.54")
        .with_command("server -s3 -dir=/data")
        .with_env("AWS_ACCESS_KEY_ID", ACCESS)
        .with_env("AWS_SECRET_ACCESS_KEY", SECRET)
        .with_exposed_ports(8333)
    )
    with container:
        url = f"http://{container.get_container_host_ip()}:{container.get_exposed_port(8333)}"
        s3 = S3Storage(url, ACCESS, SECRET)
        deadline = time.time() + 90
        while True:
            try:
                s3.ensure_bucket("catalog-images")
                break
            except Exception:
                if time.time() > deadline:
                    raise
                time.sleep(1)
        s3.ensure_bucket("training-artifacts")
        client = s3._client
        client.put_object(Bucket="catalog-images", Key="exports/d1/manifest.json", Body=manifest_bytes())
        for i in range(5):
            client.put_object(Bucket="catalog-images", Key=f"datasets/d1/{i}.clean", Body=jpeg())
        yield s3


def publish(brokers: str, job_id: str, message) -> None:
    producer = Producer({"bootstrap.servers": brokers})
    producer.produce(REQUEST_TOPIC, key=job_id, value=envelope(message, event_id=str(uuid.uuid4()), traceparent=TRACEPARENT))
    assert producer.flush(10) == 0


def reports(brokers: str, job_id: str, until: str, timeout: float = 60) -> list[EventEnvelope]:
    consumer = Consumer({"bootstrap.servers": brokers, "group.id": f"test-{uuid.uuid4()}", "auto.offset.reset": "earliest"})
    consumer.subscribe([REPORT_TOPIC])
    seen: list[EventEnvelope] = []
    deadline = time.time() + timeout
    try:
        while time.time() < deadline:
            message = consumer.poll(0.5)
            if message is None or message.error():
                continue
            env = EventEnvelope.FromString(message.value())
            if env.aggregate_id != job_id:
                continue
            seen.append(env)
            if env.event_type.endswith(until):
                return seen
    finally:
        consumer.close()
    raise AssertionError(f"no {until} for {job_id}; saw {[e.event_type for e in seen]}")


def request(job_id: str, epochs: int) -> TrainingRequested:
    return TrainingRequested(
        job_id=job_id,
        dataset_id="d1",
        bucket="catalog-images",
        manifest_key="exports/d1/manifest.json",
        labels=LABELS,
        epochs=epochs,
        artifact_prefix=f"jobs/{job_id}/",
    )


def start_worker(kafka, storage, tmp_path) -> tuple[KafkaWorker, CancelWatcher]:
    cancels = CancelWatcher(kafka, "ml-worker")
    cancels.start()

    def make_runner(reporter, is_cancelled):
        return JobRunner(storage, FakeTrainer(0.3), None, reporter, "training-artifacts", "it-worker", tmp_path, is_cancelled)

    return KafkaWorker(kafka, "ml-worker", make_runner, cancels), cancels


@pytest.fixture
def worker(kafka, storage, tmp_path):
    w, cancels = start_worker(kafka, storage, tmp_path)
    stop = threading.Event()
    thread = threading.Thread(target=w.run_forever, args=(stop,), daemon=True)
    thread.start()
    yield w
    stop.set()
    thread.join(10)
    w.close()
    cancels.stop()


def test_takes_a_job_trains_uploads_and_reports(kafka, storage, worker):
    publish(kafka, "job-ok", request("job-ok", 3))

    events = reports(kafka, "job-ok", "TrainingSucceeded")

    types = [e.event_type.rsplit(".", 1)[1] for e in events]
    assert types == ["TrainingStarted", "TrainingProgress", "TrainingProgress", "TrainingProgress", "TrainingSucceeded"]
    assert all(e.traceparent == TRACEPARENT for e in events)
    assert len({e.event_id for e in events}) == len(events)
    done = TrainingSucceeded()
    events[-1].payload.Unpack(done)
    assert done.onnx_key == "jobs/job-ok/model.onnx"
    assert storage.get("training-artifacts", "jobs/job-ok/model.onnx").startswith(b"not a real model")
    assert b"uah-500" in storage.get("training-artifacts", "jobs/job-ok/labels.json")


def test_job_cancelled_while_no_worker_ran_is_dropped(kafka, storage, tmp_path):
    publish(kafka, "job-late", request("job-late", 2))
    publish(kafka, "job-late", TrainingCancelled(job_id="job-late"))

    w, cancels = start_worker(kafka, storage, tmp_path)
    try:
        deadline = time.time() + 60
        outcome = None
        while outcome is None and time.time() < deadline:
            outcome = w.run_once()
    finally:
        w.close()
        cancels.stop()

    assert outcome == "cancelled"


def test_missing_dataset_is_reported_as_failed(kafka, worker):
    bad = request("job-bad", 2)
    bad.manifest_key = "exports/nope/manifest.json"
    publish(kafka, "job-bad", bad)

    events = reports(kafka, "job-bad", "TrainingFailed")

    assert events[-1].event_type == "sensepath.training.v1.TrainingFailed"


def test_cancel_stops_a_running_job(kafka, worker):
    publish(kafka, "job-stop", request("job-stop", 200))
    reports(kafka, "job-stop", "TrainingProgress")

    publish(kafka, "job-stop", TrainingCancelled(job_id="job-stop"))

    time.sleep(3)
    consumer_view = reports(kafka, "job-stop", "TrainingProgress")
    progress_count = sum(e.event_type.endswith("TrainingProgress") for e in consumer_view)
    assert progress_count < 200
    with pytest.raises(AssertionError):
        reports(kafka, "job-stop", "TrainingSucceeded", timeout=5)
