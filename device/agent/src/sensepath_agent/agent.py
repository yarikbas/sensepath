"""What the agent does: pair once, then keep the newest signed package installed.

Online: ask the service for the latest package, download, check its SHA-256 against what the
service said, verify the signature, install, and report each step. Offline: import a zip copied
from the website by cable or USB stick; the same signature check applies.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from pathlib import Path

from .api import ServiceApi, ServiceError
from .package import InvalidPackageError
from .store import AgentStore

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Installed:
    package_id: str


@dataclass(frozen=True)
class NothingNew:
    pass


@dataclass(frozen=True)
class NotPaired:
    pass


@dataclass(frozen=True)
class Failed:
    reason: str


SyncResult = Installed | NothingNew | NotPaired | Failed


class Agent:
    def __init__(self, store: AgentStore, api: ServiceApi) -> None:
        self.store = store
        self._api = api

    def pair(self, code: str, name: str) -> str:
        device_id, token = self._api.pair(code.strip(), name)
        self.store.save_pairing(device_id, token)
        self.store.save_keys(self._api.with_token(token).signing_keys())
        log.info("paired as device %s", device_id)
        return device_id

    def sync(self) -> SyncResult:
        pairing = self.store.pairing()
        if pairing is None:
            return NotPaired()
        api = self._api.with_token(pairing[1])
        # Keys first: a package signed with a new key arrives only after the key is published.
        self.store.save_keys(api.signing_keys())
        remote = api.latest()
        current = self.store.current()
        if remote is None:
            return NothingNew()
        if current is not None and current.package_id == remote.package_id:
            if not remote.already_installed:  # an earlier report was lost, or the package came from a USB stick
                self._report(api, remote.package_id, "installed")
            return NothingNew()

        data = api.download(remote.package_id)
        if remote.sha256 and hashlib.sha256(data).hexdigest() != remote.sha256:
            return self._fail(api, remote.package_id, "download checksum does not match")
        self._report(api, remote.package_id, "downloaded")
        try:
            installed = self.store.install(data)
        except InvalidPackageError as error:
            return self._fail(api, remote.package_id, str(error))
        self._report(api, installed.package_id, "installed")
        log.info(
            "installed package %s (model v%s, settings v%s)",
            installed.package_id,
            installed.model_version,
            installed.config_version,
        )
        return Installed(installed.package_id)

    def import_file(self, path: Path) -> SyncResult:
        """Offline install from a zip the user downloaded on the website."""
        try:
            installed = self.store.install(path.read_bytes())
        except (InvalidPackageError, OSError) as error:
            log.warning("package %s refused: %s", path, error)
            return Failed(str(error))
        return Installed(installed.package_id)

    def _fail(self, api: ServiceApi, package_id: str, reason: str) -> Failed:
        log.warning("package %s refused: %s", package_id, reason)
        self._report(api, package_id, "failed", reason[:500])
        return Failed(reason)

    @staticmethod
    def _report(api: ServiceApi, package_id: str, kind: str, detail: str | None = None) -> None:
        """Reports only inform the website: a lost one must not stop the installation. "installed" is repeated by sync."""
        try:
            api.report(package_id, kind, detail)
        except ServiceError as error:
            log.info("could not report %s for package %s: %s", kind, package_id, error)
