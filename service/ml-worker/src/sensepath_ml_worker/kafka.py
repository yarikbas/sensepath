"""The Kafka side of the worker: takes jobs one at a time, reports back, notices cancels.

* Requests come from ``training.job-requests`` in the shared consumer group, so several workers
  split the queue and each job goes to one of them. The offset is committed only after the job
  ends, so a worker that crashes mid-job leaves it for the next one (at-least-once; the training
  service's inbox drops repeated reports).
* While a job runs, the consumer is paused but keeps polling so the group does not drop it.
* The cancel of a job sits behind it in the same partition, so a separate watcher with its own group
  reads the whole topic ahead of the worker and remembers cancelled job ids. No job starts before the
  watcher has caught up, so a job cancelled while no worker ran is dropped too.
"""

from __future__ import annotations

import logging
import threading
import uuid
from collections.abc import Callable

from confluent_kafka import Consumer, KafkaError, Producer, TopicPartition

from .events import REPORT_TOPIC, REQUEST_TOPIC, EventFactory, OutgoingMessage, decode_request, traceparent_of
from .ports import EpochReport, Metrics, Reporter
from .runner import Job, JobRunner, Outcome

log = logging.getLogger(__name__)


class KafkaReporter:
    """Sends a job's reports to ``training.worker-events`` and waits until Kafka has them."""

    def __init__(self, producer: Producer, events: EventFactory) -> None:
        self._producer = producer
        self._events = events

    def started(self, job_id: str, worker: str) -> None:
        self._send(self._events.started(job_id, worker))

    def progress(self, job_id: str, report: EpochReport) -> None:
        self._send(self._events.progress(job_id, report))

    def succeeded(self, job_id: str, metrics: Metrics, onnx_key: str, blob_key: str) -> None:
        self._send(self._events.succeeded(job_id, metrics, onnx_key, blob_key))

    def failed(self, job_id: str, reason: str) -> None:
        self._send(self._events.failed(job_id, reason))

    def _send(self, message: OutgoingMessage) -> None:
        errors: list[KafkaError] = []
        self._producer.produce(
            REPORT_TOPIC,
            key=message.key,
            value=message.value,
            headers=message.headers,
            on_delivery=lambda err, _msg: errors.append(err) if err else None,
        )
        if self._producer.flush(30) > 0 or errors:
            raise RuntimeError(f"Could not deliver a report to {REPORT_TOPIC}: {errors or 'timeout'}")


class CancelWatcher:
    """Remembers which jobs were cancelled, also before this worker started."""

    def __init__(self, brokers: str, group_prefix: str) -> None:
        self._cancelled: set[str] = set()
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._caught_up = threading.Event()
        self._unread: set[int] = set()
        self._consumer = Consumer(
            {
                "bootstrap.servers": brokers,
                "group.id": f"{group_prefix}-cancels-{uuid.uuid4()}",
                "auto.offset.reset": "earliest",
                "enable.auto.commit": False,
                "enable.partition.eof": True,
            }
        )
        self._thread = threading.Thread(target=self._run, name="cancel-watcher", daemon=True)

    def start(self) -> None:
        self._consumer.subscribe([REQUEST_TOPIC], on_assign=self._on_assign)
        self._thread.start()

    def wait_until_caught_up(self) -> None:
        self._caught_up.wait()

    def add(self, job_id: str) -> None:
        with self._lock:
            self._cancelled.add(job_id)

    def is_cancelled(self, job_id: str) -> bool:
        with self._lock:
            return job_id in self._cancelled

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(10)

    def _on_assign(self, _consumer: Consumer, partitions: list[TopicPartition]) -> None:
        self._unread = {p.partition for p in partitions}

    def _run(self) -> None:
        try:
            while not self._stop.is_set():
                message = self._consumer.poll(0.5)
                if message is None:
                    continue
                if message.error():
                    if message.error().code() == KafkaError._PARTITION_EOF:
                        self._unread.discard(message.partition())
                        if not self._unread:
                            self._caught_up.set()
                    continue
                decoded = decode_request(message.value())
                if isinstance(decoded, str):
                    log.info("Job %s was cancelled", decoded)
                    self.add(decoded)
        finally:
            self._consumer.close()


class KafkaWorker:
    def __init__(
        self,
        brokers: str,
        group: str,
        make_runner: Callable[[Reporter, Callable[[str], bool]], JobRunner],
        cancels: CancelWatcher,
    ) -> None:
        self._consumer = Consumer(
            {
                "bootstrap.servers": brokers,
                "group.id": group,
                "auto.offset.reset": "earliest",
                "enable.auto.commit": False,
                # A job can take hours; the consumer keeps polling while paused, so this is a safety net.
                "max.poll.interval.ms": 600000,
            }
        )
        self._producer = Producer({"bootstrap.servers": brokers, "enable.idempotence": True, "acks": "all"})
        self._make_runner = make_runner
        self._cancels = cancels
        self._consumer.subscribe([REQUEST_TOPIC])

    def run_once(self, timeout: float = 1.0) -> Outcome | None:
        """Takes at most one message. Returns the job outcome, or None when there was no job."""
        message = self._consumer.poll(timeout)
        if message is None:
            return None
        if message.error():
            if message.error().code() != KafkaError._PARTITION_EOF:
                log.warning("Kafka: %s", message.error())
            return None

        decoded = decode_request(message.value())
        outcome: Outcome | None = None
        if isinstance(decoded, str):
            self._cancels.add(decoded)
        elif isinstance(decoded, Job):
            outcome = self._run_job(decoded, traceparent_of(message.value()))
        self._consumer.commit(message=message, asynchronous=False)
        return outcome

    def _run_job(self, job: Job, traceparent: str) -> Outcome:
        log.info("Taking job %s (dataset %s, %d epochs)", job.job_id, job.dataset_id, job.epochs)
        reporter = KafkaReporter(self._producer, EventFactory(attempt=str(uuid.uuid4()), traceparent=traceparent))
        runner = self._make_runner(reporter, self._cancels.is_cancelled)
        result: list[Outcome] = []

        def run() -> None:
            self._cancels.wait_until_caught_up()
            result.append(runner.run(job))

        thread = threading.Thread(target=run, name=f"job-{job.job_id}")
        assignment = self._consumer.assignment()
        self._consumer.pause(assignment)
        thread.start()
        while thread.is_alive():
            self._consumer.poll(1.0)  # paused: returns nothing, keeps the group membership alive
            thread.join(0.1)
        self._consumer.resume(self._consumer.assignment())
        outcome = result[0] if result else "failed"
        log.info("Job %s %s", job.job_id, outcome)
        return outcome

    def run_forever(self, stop: threading.Event) -> None:
        while not stop.is_set():
            self.run_once()

    def close(self) -> None:
        self._producer.flush(10)
        self._consumer.close()
