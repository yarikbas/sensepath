"""Entry point: ``ml-worker`` (or ``python -m sensepath_ml_worker.main``)."""

from __future__ import annotations

import logging
import os
import signal
import sys
import threading
from collections.abc import Callable

from .config import Config
from .health import serve_health
from .kafka import CancelWatcher, KafkaWorker
from .ports import BlobCompiler, Reporter, Trainer
from .runner import JobRunner
from .s3 import S3Storage
from .site_worker import KeyRefused, SiteClient, SiteWorker

log = logging.getLogger("sensepath_ml_worker")


def make_trainer(config: Config) -> Trainer:
    if config.trainer == "fake":
        from .trainers.fake import FakeTrainer

        log.warning("Using the FAKE trainer: models are placeholders, for smoke tests only")
        return FakeTrainer()
    from .trainers.yolox_trainer import YoloxTrainer

    return YoloxTrainer(pretrained=config.pretrained_weights, device=config.device)


def make_compiler(config: Config) -> BlobCompiler | None:
    if not config.compile_blob or config.trainer == "fake":
        return None
    from .blob import BlobConverterCompiler

    return BlobConverterCompiler()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    config = Config.from_env(os.environ)
    if config.site_url:
        run_for_site(config)
    else:
        run_in_cluster(config)


def run_for_site(config: Config) -> None:
    """On a connected computer. Ctrl+C stops at once; an unfinished training starts over at the next run."""
    worker = SiteWorker(
        SiteClient(config.site_url, config.site_key), make_trainer(config), make_compiler(config), config.work_root
    )
    log.info("Waiting for trainings from %s. Keep this window open; Ctrl+C stops.", config.site_url)
    try:
        worker.run_forever(threading.Event())
    except KeyRefused as error:
        sys.exit(str(error))
    except KeyboardInterrupt:
        log.info("Stopped")


def run_in_cluster(config: Config) -> None:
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
