"""Entry point: ``ml-worker`` (or ``python -m sensepath_ml_worker.main``)."""

from __future__ import annotations

import logging
import os
import signal
import threading
from collections.abc import Callable

from .config import Config
from .health import serve_health
from .kafka import CancelWatcher, KafkaWorker
from .ports import BlobCompiler, Reporter, Trainer
from .runner import JobRunner
from .s3 import S3Storage

log = logging.getLogger("sensepath_ml_worker")


def make_trainer(config: Config) -> Trainer:
    if config.trainer == "fake":
        from .trainers.fake import FakeTrainer

        log.warning("Using the FAKE trainer: models are placeholders, for smoke tests only")
        return FakeTrainer()
    from .trainers.yolox_trainer import YoloxTrainer

    return YoloxTrainer(pretrained=config.pretrained_weights)


def make_compiler(config: Config) -> BlobCompiler | None:
    if not config.compile_blob or config.trainer == "fake":
        return None
    from .blob import BlobConverterCompiler

    return BlobConverterCompiler()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    config = Config.from_env(os.environ)
    storage = S3Storage(config.storage_url, config.access_key, config.secret_key, config.storage_region)
    storage.ensure_bucket(config.artifact_bucket)
    trainer = make_trainer(config)
    compiler = make_compiler(config)

    def make_runner(reporter: Reporter, is_cancelled: Callable[[str], bool]) -> JobRunner:
        return JobRunner(
            storage, trainer, compiler, reporter, config.artifact_bucket, config.worker_name, config.work_root, is_cancelled
        )

    cancels = CancelWatcher(config.kafka_brokers, config.kafka_group)
    cancels.start()
    worker = KafkaWorker(config.kafka_brokers, config.kafka_group, make_runner, cancels)
    serve_health(config.port, ready=lambda: True)

    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    log.info("ml-worker %s waiting for jobs (trainer: %s)", config.worker_name, config.trainer)
    try:
        worker.run_forever(stop)
    finally:
        worker.close()
        cancels.stop()


if __name__ == "__main__":
    main()
