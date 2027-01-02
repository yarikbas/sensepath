"""The Kafka side without a broker: what happens when Kafka or the worker itself misbehaves."""

import threading
from types import SimpleNamespace

import pytest
from confluent_kafka import KafkaError, TopicPartition
from helpers import LABELS
from sensepath.training.v1.events_pb2 import TrainingCancelled, TrainingRequested
from test_events import envelope

from sensepath_ml_worker import kafka
from sensepath_ml_worker.events import REQUEST_TOPIC, EventFactory
from sensepath_ml_worker.kafka import CancelWatcher, KafkaReporter, KafkaWorker
from sensepath_ml_worker.ports import EpochReport


class Message:
    def __init__(self, value=b"", offset=0, error=None):
        self._value, self._offset, self._error = value, offset, error

    def value(self):
        return self._value

    def error(self):
        return self._error

    def topic(self):
        return REQUEST_TOPIC

    def partition(self):
        return 0

    def offset(self):
        return self._offset


class FakeConsumer:
    def __init__(self, *messages):
        self.messages = list(messages)
        self.calls: list[tuple] = []
        self.assigned = [TopicPartition(REQUEST_TOPIC, 0)]
        self.on_assign = None

    def subscribe(self, topics, on_assign=None):
        self.on_assign = on_assign

    def poll(self, timeout):
        threading.Event().wait(0.005)
        message = self.messages.pop(0) if self.messages else None
        if isinstance(message, Exception):
            raise message
        return message

    def assignment(self):
        return self.assigned

    def __getattr__(self, name):
        return lambda *args, **kwargs: self.calls.append((name, args, kwargs))

    def names(self):
        return [name for name, _, _ in self.calls]


def requested(offset=0):
    return Message(envelope(TrainingRequested(job_id="j1", dataset_id="d1", labels=LABELS, epochs=3)), offset)


@pytest.fixture
def make_worker(monkeypatch):
    monkeypatch.setattr(kafka, "Producer", lambda settings: None)

    def make(consumer, run, cancelled=()):
        monkeypatch.setattr(kafka, "Consumer", lambda settings: consumer)
        cancels = SimpleNamespace(
            wait_until_caught_up=lambda: None, is_cancelled=lambda job_id: job_id in cancelled, add=lambda job_id: None
        )
        return KafkaWorker("b", "g", lambda reporter, is_cancelled: SimpleNamespace(run=lambda job: run(is_cancelled)), cancels)

    return make


def test_the_watcher_starts_again_after_a_failure(monkeypatch):
    monkeypatch.setattr(kafka, "RESTART_SECONDS", 0.01)
    end = Message(error=SimpleNamespace(code=lambda: KafkaError._PARTITION_EOF))
    consumers = [
        FakeConsumer(RuntimeError("broker is gone")),
        FakeConsumer(Message(envelope(TrainingCancelled(job_id="j1"))), end),
    ]
    watcher = CancelWatcher("b", "g", make_consumer=lambda settings: consumers.pop(0))
    watcher.start()

    watcher.wait_until_caught_up(5)

    assert watcher.is_cancelled("j1")
    watcher.stop()


def test_a_job_does_not_wait_forever_for_the_watcher(caplog):
    CancelWatcher("b", "g", make_consumer=lambda settings: FakeConsumer()).wait_until_caught_up(0.01)

    assert "not known yet" in caplog.text


def test_stopping_the_worker_ends_the_training_and_leaves_the_job_for_the_next_one(make_worker):
    consumer, stop = FakeConsumer(requested()), threading.Event()

    def run(is_cancelled):
        assert not is_cancelled("j1")
        stop.set()
        return "cancelled" if is_cancelled("j1") else "succeeded"

    make_worker(consumer, run).run_forever(stop)

    assert "commit" not in consumer.names()


def test_a_cancelled_job_is_done_with(make_worker):
    consumer = FakeConsumer(requested(offset=4))

    assert make_worker(consumer, lambda is_cancelled: "cancelled", cancelled=("j1",)).run_once() == "cancelled"

    (committed,) = [kwargs["offsets"][0].offset for name, _, kwargs in consumer.calls if name == "commit"]
    assert committed == 5


def test_a_report_that_kafka_did_not_take_stops_the_worker_with_the_job_still_in_the_queue(make_worker):
    consumer = FakeConsumer(requested())

    def run(is_cancelled):
        raise RuntimeError("Could not deliver a report")

    with pytest.raises(RuntimeError, match="deliver"):
        make_worker(consumer, run).run_once()
    assert "commit" not in consumer.names()


def test_a_queue_dealt_out_again_during_a_job_waits_and_goes_on_after_it(make_worker):
    consumer = FakeConsumer(requested(offset=7))

    def run(is_cancelled):
        consumer.calls.clear()
        consumer.on_assign(consumer, consumer.assigned)
        assert consumer.names() == ["assign", "pause"]
        return "succeeded"

    worker = make_worker(consumer, run)
    assert worker.run_once() == "succeeded"

    assert consumer.names() == ["assign", "pause", "resume", "commit", "seek"]
    assert consumer.calls[-1][1][0].offset == 8
    consumer.calls.clear()
    consumer.on_assign(consumer, consumer.assigned)
    assert consumer.names() == ["assign"]  # nothing runs now


def test_epochs_of_a_training_that_started_over_are_new_events():
    sent = []

    class Producer:
        def produce(self, topic, key, value, headers, on_delivery):
            sent.append(dict(headers)["event-id"])

        def flush(self, timeout):
            return 0

    reporter = KafkaReporter(Producer(), EventFactory(attempt="a1"))
    for epoch in (1, 2, 1, 2):
        reporter.progress("j1", EpochReport(epoch, 5, 1.0, 0.1))

    assert len(set(sent)) == 4
