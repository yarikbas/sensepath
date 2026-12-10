"""The Kafka side: one request at a time from ``devices.package-requested``, results to ``packager.package-events``.

The offset is committed only after the result is in Kafka, so a crash means the request is built
again (the zip comes out the same and the result keeps its event id, so devices' inbox drops the copy).
A storage or broker outage rewinds to the same request and tries again a little later.
"""

from __future__ import annotations

import logging
import threading

from confluent_kafka import Consumer, KafkaError, Producer, TopicPartition

from .builder import PackageBuilder
from .events import REQUEST_TOPIC, RESULT_TOPIC, decode_request, result_message, traceparent_of

log = logging.getLogger(__name__)

RETRY_DELAY_SECONDS = 5.0


class PackagerWorker:
    def __init__(self, brokers: str, group: str, builder: PackageBuilder) -> None:
        self._builder = builder
        self._consumer = Consumer(
            {
                "bootstrap.servers": brokers,
                "group.id": group,
                "auto.offset.reset": "earliest",
                "enable.auto.commit": False,
            }
        )
        self._producer = Producer({"bootstrap.servers": brokers, "enable.idempotence": True})
        self._failed_last = False
        self._consumer.subscribe([REQUEST_TOPIC])

    def run_forever(self, stop: threading.Event) -> None:
        while not stop.is_set():
            if not self.poll_once(0.5):
                continue
            if self._failed_last:
                stop.wait(RETRY_DELAY_SECONDS)

    def poll_once(self, timeout: float) -> bool:
        message = self._consumer.poll(timeout)
        if message is None:
            return False
        if message.error():
            if message.error().code() != KafkaError._PARTITION_EOF:
                log.warning("Kafka: %s", message.error())
            return False
        self._failed_last = False
        request = decode_request(message.value())
        if request is None:
            self._consumer.commit(message=message, asynchronous=False)
            return True
        try:
            result = self._builder.build(request)
            self._send(result_message(request.package_id, result, traceparent_of(message.value())))
        except Exception:
            log.exception("package %s could not be built now; will retry", request.package_id)
            self._consumer.seek(TopicPartition(message.topic(), message.partition(), message.offset()))
            self._failed_last = True
            return True
        self._consumer.commit(message=message, asynchronous=False)
        return True

    def _send(self, message) -> None:
        errors: list[KafkaError] = []
        self._producer.produce(
            RESULT_TOPIC,
            key=message.key,
            value=message.value,
            headers=message.headers,
            on_delivery=lambda err, _msg: errors.append(err) if err else None,
        )
        if self._producer.flush(30) > 0 or errors:
            raise RuntimeError(f"Could not deliver a result to {RESULT_TOPIC}: {errors or 'timeout'}")

    def close(self) -> None:
        self._consumer.close()
        self._producer.flush(10)
