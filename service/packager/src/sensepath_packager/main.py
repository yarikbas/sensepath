"""Entry point: ``packager`` (or ``python -m sensepath_packager.main``)."""

from __future__ import annotations

import logging
import os
import signal
import threading

from .builder import PackageBuilder
from .config import Config
from .health import serve_health
from .kafka import PackagerWorker
from .s3 import S3Storage
from .signing import Signer
from .specialists import OWN_THINGS

log = logging.getLogger("sensepath_packager")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    config = Config.from_env(os.environ)
    signer = Signer.from_pem(config.private_key_pem)
    storage = S3Storage(config.storage_url, config.access_key, config.secret_key, config.storage_region)
    storage.ensure_bucket(config.package_bucket)
    builder = PackageBuilder(storage, signer, config.package_bucket, OWN_THINGS)
    public_key = builder.publish_public_key()

    worker = PackagerWorker(config.kafka_brokers, config.kafka_group, builder)
    serve_health(config.port, ready=lambda: True)

    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    log.info("packager waiting for package requests (signing key %s, public key at %s)", signer.key_id, public_key)
    try:
        worker.run_forever(stop)
    finally:
        worker.close()


if __name__ == "__main__":
    main()
