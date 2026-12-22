"""One package request start to end: build the zip on disk, upload it, say where it is (or why it failed)."""

from __future__ import annotations

import hashlib
import logging
import tempfile
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import BinaryIO, Protocol

from .package import PackageRequest, build_package
from .signing import Signer

log = logging.getLogger(__name__)


class StorageError(Exception):
    """The storage does not answer or refuses to: the request is fine and is tried again later."""


class Storage(Protocol):
    """Raises ``FileNotFoundError`` for a missing file and ``StorageError`` for everything else that goes wrong."""

    def read(self, bucket: str, key: str) -> Iterator[bytes]: ...

    def put(self, bucket: str, key: str, data: bytes | BinaryIO, content_type: str) -> None: ...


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
            with tempfile.TemporaryFile(suffix=".zip") as package:
                build_package(request, self._storage, self._signer, self._clock(), package)
                size = package.tell()
                package.seek(0)
                sha256 = hashlib.file_digest(package, "sha256").hexdigest()
                package.seek(0)
                key = f"packages/{request.package_id}.zip"
                self._storage.put(self._bucket, key, package, "application/zip")
        except StorageError:
            raise
        except FileNotFoundError as error:
            return Failed(f"File not found: {error.args[0] if error.args else error}")
        except ValueError as error:
            return Failed(str(error))
        except Exception:
            # Trying again would end the same way and hold up everyone else's packages.
            log.exception("package %s cannot be built", request.package_id)
            return Failed("The package could not be built")
        log.info("package %s built: %s bytes", request.package_id, size)
        return Built(self._bucket, key, size, sha256, self._signer.key_id)

    def publish_public_key(self) -> str:
        """Puts the public key next to the packages, where devices and the devices service can fetch it."""
        key = f"keys/{self._signer.key_id}.pem"
        self._storage.put(self._bucket, key, self._signer.public_key_pem, "application/x-pem-file")
        return key
