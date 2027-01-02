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
from typing import Any

from confluent_kafka import Consumer, KafkaError, KafkaException, Producer, TopicPartition

from .events import REPORT_TOPIC, REQUEST_TOPIC, EventFactory, OutgoingMessage, decode_request, traceparent_of
from .ports import EpochReport, Metrics, Reporter
from .runner import Job, JobRunner, Outcome

log = logging.getLogger(__name__)

CATCH_UP_SECONDS = 60.0
RESTART_SECONDS = 5.0


class KafkaReporter:
    """Sends a job's reports to ``training.worker-events`` and waits until Kafka has them."""

    def __init__(self, producer: Producer, events: EventFactory) -> None:
        self._producer = producer
        self._events = events
        self._run = 1
        self._epoch = 0

    def started(self, job_id: str, worker: str) -> None:
        self._send(self._events.started(job_id, worker))

    def progress(self, job_id: str, report: EpochReport) -> None:
        if report.epoch <= self._epoch:
            self._run += 1  # out of GPU memory: the trainer started over with fewer photos at a time
        self._epoch = report.epoch
        self._send(self._events.progress(job_id, report, self._run))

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

    def __init__(self, brokers: str, group_prefix: str, make_consumer: Callable[[dict[str, Any]], Any] = Consumer) -> None:
        self._make_consumer = make_consumer
        self._cancelled: set[str] = set()
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._caught_up = threading.Event()
        self._unread: set[int] = set()
        self._settings: dict[str, Any] = {
            "bootstrap.servers": brokers,
            "group.id": f"{group_prefix}-cancels-{uuid.uuid4()}",
            "auto.offset.reset": "earliest",
            "enable.auto.commit": False,
            "enable.partition.eof": True,
        }
        self._thread = threading.Thread(target=self._run, name="cancel-watcher", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def wait_until_caught_up(self, timeout: float = CATCH_UP_SECONDS) -> None:
        """Not forever: training a cancelled job is a waste, but a job that never starts is worse."""
        if not self._caught_up.wait(timeout):
            log.warning("The cancelled jobs are not known yet; starting without them")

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
        while not self._stop.is_set():
            try:
                self._watch()
            except Exception:  # noqa: BLE001 - without the watcher no cancel would be noticed any more
                log.exception("The watcher of cancelled jobs failed; starting it again")
                self._stop.wait(RESTART_SECONDS)

    def _watch(self) -> None:
        consumer = self._make_consumer(self._settings)
        try:
            consumer.subscribe([REQUEST_TOPIC], on_assign=self._on_assign)
            while not self._stop.is_set():
                message = consumer.poll(0.5)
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
            consumer.close()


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
        self._stop = threading.Event()
        self._busy = False
        self._reassigned = False
        self._consumer.subscribe([REQUEST_TOPIC], on_assign=self._on_assign)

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
            if outcome == "stopped":
                return outcome  # not committed, so the next worker takes the job
        self._finish(message)
        return outcome

    def _on_assign(self, consumer: Consumer, partitions: list[TopicPartition]) -> None:
        """Partitions that come in the middle of a job wait like the ones before them."""
        consumer.assign(partitions)
        if self._busy:
            self._reassigned = True
            consumer.pause(partitions)

    def _finish(self, message: Any) -> None:
        after = TopicPartition(message.topic(), message.partition(), message.offset() + 1)
        try:
            self._consumer.commit(offsets=[after], asynchronous=False)
            mine = {(p.topic, p.partition) for p in self._consumer.assignment()}
            if self._reassigned and (after.topic, after.partition) in mine:
                self._consumer.seek(after)  # the queue was dealt out again from this very job
        except KafkaException as error:
            log.warning("The queue belongs to another worker now, which may repeat the job: %s", error)
        self._reassigned = False

    def _run_job(self, job: Job, traceparent: str) -> Outcome:
        log.info("Taking job %s (dataset %s, %d epochs)", job.job_id, job.dataset_id, job.epochs)
        reporter = KafkaReporter(self._producer, EventFactory(attempt=str(uuid.uuid4()), traceparent=traceparent))
        runner = self._make_runner(reporter, lambda job_id: self._stop.is_set() or self._cancels.is_cancelled(job_id))
        result: list[Outcome] = []
        errors: list[Exception] = []

        def run() -> None:
            try:
                self._cancels.wait_until_caught_up()
                result.append(runner.run(job))
            except Exception as error:  # noqa: BLE001 - raised again below, in the thread that can stop the worker
                errors.append(error)

        thread = threading.Thread(target=run, name=f"job-{job.job_id}")
        self._busy = True
        self._consumer.pause(self._consumer.assignment())
        thread.start()
        while thread.is_alive():
            self._consumer.poll(1.0)  # paused: returns nothing, keeps the group membership alive
            thread.join(0.1)
        self._busy = False
        self._consumer.resume(self._consumer.assignment())
        if errors:
            raise errors[0]  # Kafka did not take a report. The job is not committed: it runs again after a restart
        outcome = result[0]
        if outcome == "cancelled" and not self._cancels.is_cancelled(job.job_id):
            outcome = "stopped"
        log.info("Job %s %s", job.job_id, outcome)
        return outcome

    def run_forever(self, stop: threading.Event) -> None:
        """``stop`` also ends a running training after its current epoch; another worker starts it over."""
        self._stop = stop
        while not stop.is_set():
            self.run_once()

    def close(self) -> None:
        self._producer.flush(10)
        self._consumer.close()
