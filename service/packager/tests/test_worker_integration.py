"""The real loop: a request on Kafka, the model in SeaweedFS, the signed zip back in SeaweedFS. Needs Docker."""

import socket
import threading
import time
import uuid

import pytest
from confluent_kafka import Consumer, Producer
from confluent_kafka.admin import AdminClient, NewTopic
from helpers import BLOB, ONNX
from sensepath.common.v1.envelope_pb2 import EventEnvelope
from sensepath.packager.v1.events_pb2 import PackageBuilt, PackageFailed
from test_events import TRACEPARENT, envelope, requested
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

from sensepath_packager.builder import PackageBuilder
from sensepath_packager.events import REQUEST_TOPIC, RESULT_TOPIC
from sensepath_packager.kafka import PackagerWorker
from sensepath_packager.package import verify_package
from sensepath_packager.s3 import S3Storage
from sensepath_packager.signing import Signer, generate_private_key_pem

pytestmark = pytest.mark.integration

ACCESS, SECRET = "packager-test", "packager-test-secret"
SIGNER = Signer.from_pem(generate_private_key_pem())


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
        for future in admin.create_topics([NewTopic(t, 1, 1) for t in (REQUEST_TOPIC, RESULT_TOPIC)]).values():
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
                s3.ensure_bucket("training-artifacts")
                break
            except Exception:
                if time.time() > deadline:
                    raise
                time.sleep(1)
        s3.ensure_bucket("device-packages")
        s3.put("training-artifacts", "jobs/j1/model.onnx", ONNX, "application/octet-stream")
        s3.put("training-artifacts", "jobs/j1/model.blob", BLOB, "application/octet-stream")
        yield s3


@pytest.fixture
def worker(kafka, storage):
    worker = PackagerWorker(kafka, "packager", PackageBuilder(storage, SIGNER, "device-packages"))
    stop = threading.Event()
    thread = threading.Thread(target=worker.run_forever, args=(stop,), daemon=True)
    thread.start()
    yield worker
    stop.set()
    thread.join(15)
    worker.close()


def publish(brokers: str, message) -> None:
    producer = Producer({"bootstrap.servers": brokers})
    producer.produce(REQUEST_TOPIC, key=message.package_id, value=envelope(message, traceparent=TRACEPARENT))
    assert producer.flush(10) == 0


def result_for(brokers: str, package_id: str, timeout: float = 60) -> EventEnvelope:
    consumer = Consumer({"bootstrap.servers": brokers, "group.id": f"test-{uuid.uuid4()}", "auto.offset.reset": "earliest"})
    consumer.subscribe([RESULT_TOPIC])
    deadline = time.time() + timeout
    try:
        while time.time() < deadline:
            message = consumer.poll(0.5)
            if message is None or message.error():
                continue
            env = EventEnvelope.FromString(message.value())
            if env.aggregate_id == package_id:
                return env
    finally:
        consumer.close()
    raise AssertionError(f"no result for {package_id}")


def test_a_request_becomes_a_signed_zip_in_storage(kafka, storage, worker):
    package_id = str(uuid.uuid4())

    publish(kafka, requested(package_id))

    env = result_for(kafka, package_id)
    built = PackageBuilt()
    assert env.payload.Unpack(built)
    assert env.traceparent == TRACEPARENT
    data = b"".join(storage.read(built.bucket, built.key))
    assert len(data) == built.size_bytes
    manifest = verify_package(data, {SIGNER.key_id: SIGNER.public_key_b64})
    assert manifest["packageId"] == package_id
    assert manifest["model"]["blob"] == "model/detector.blob"


def test_a_request_for_a_missing_model_is_reported_as_failed(kafka, worker):
    package_id = str(uuid.uuid4())
    request = requested(package_id)
    request.model.onnx_key = "jobs/missing/model.onnx"

    publish(kafka, request)

    env = result_for(kafka, package_id)
    failed = PackageFailed()
    assert env.payload.Unpack(failed)
    assert "jobs/missing/model.onnx" in failed.reason
