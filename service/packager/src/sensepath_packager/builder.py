"""One package request start to end: build the zip, upload it, say where it is (or why it failed)."""

from __future__ import annotations

import hashlib
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol

from .package import PackageRequest, build_package
from .signing import Signer

log = logging.getLogger(__name__)


class Storage(Protocol):
    def get(self, bucket: str, key: str) -> bytes: ...

    def put(self, bucket: str, key: str, data: bytes, content_type: str) -> None: ...


@dataclass(frozen=True)
class Built:
    bucket: str
    key: str
    size_bytes: int
    sha256: str
    key_id: str


@dataclass(frozen=True)
class Failed:
    reason: str


class PackageBuilder:
    def __init__(self, storage: Storage, signer: Signer, bucket: str, clock: Callable[[], datetime] | None = None) -> None:
        self._storage = storage
        self._signer = signer
        self._bucket = bucket
        self._clock = clock or (lambda: datetime.now(UTC))

    def build(self, request: PackageRequest) -> Built | Failed:
        """A missing model or a bad config is the request's fault: Failed. Storage outages raise, so the request is retried."""
        try:
            data = build_package(request, self._storage, self._signer, self._clock())
        except FileNotFoundError as error:
            return Failed(f"Model file not found: {error.args[0] if error.args else error}")
        except ValueError as error:
            return Failed(str(error))
        key = f"packages/{request.package_id}.zip"
        self._storage.put(self._bucket, key, data, "application/zip")
        log.info("package %s built: %s bytes", request.package_id, len(data))
        return Built(self._bucket, key, len(data), hashlib.sha256(data).hexdigest(), self._signer.key_id)

    def publish_public_key(self) -> str:
        """Puts the public key next to the packages, where devices and the devices service can fetch it."""
        key = f"keys/{self._signer.key_id}.pem"
        self._storage.put(self._bucket, key, self._signer.public_key_pem, "application/x-pem-file")
        return key
