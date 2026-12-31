"""What the agent does: pair once, then keep the newest signed package installed.

Online: ask the service for the latest package, download, check its SHA-256 against what the
service said, verify the signature, install, and report each step. Offline: import a zip copied
from the website by cable or USB stick; the same signature check applies.

The signing keys are taken from the service once, right after pairing. So somebody who takes over the service
later still cannot make packages this device accepts; after a change of the key the device is paired again.
"""

from __future__ import annotations

import contextlib
import hashlib
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from .api import ServiceApi, ServiceError, never
from .package import InvalidPackageError
from .store import AgentStore, Pairing

#: How often the device asks whether somebody on the website has taken it.
SHOWN_EVERY_SECONDS = 2
#: The website shows a device for three minutes. After this the answer will not come any more.
GIVE_UP_SECONDS = 240
#: A damaged download is tried again at the next checks; after so many of them the fault is not in the connection.
QUICK_TRIES = 3
#: From then on the pause doubles, from five minutes to six hours: every try costs the whole package.
FIRST_PAUSE_SECONDS, LONGEST_PAUSE_SECONDS = 5 * 60, 6 * 60 * 60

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
        # A package this device will never accept: no need to download it at every check.
        self._refused: str | None = None
        #: The package that came damaged, how many times in a row, and when to try again.
        self._damaged: tuple[str, int, float] = ("", 0, 0.0)

    def connect(self, name: str, shown_as: Callable[[str], None], wait: Callable[[float], bool]) -> bool:
        """Lets people in the same network see the device on the website until one of them takes it.

        ``shown_as`` gets the name they see, ``wait`` returns True when nobody needs this any more.
        False: nobody has taken it. Until somebody does, a paired device stays with its owner."""
        old = self.store.pairing()
        shown = (self._api.with_token(old.token) if old else self._api).show(name)
        api = self._api.with_token(shown.token)
        shown_as(shown.name)
        until = time.monotonic() + GIVE_UP_SECONDS
        try:
            while time.monotonic() < until:
                enough = wait(SHOWN_EVERY_SECONDS)
                try:
                    showing = api.hide() if enough else api.showing()
                except ServiceError as error:
                    log.info("cannot ask whether the device is taken: %s", error)
                    if enough:
                        return False
                    continue
                if showing.pairing:
                    self._accept(showing.pairing)
                    return True
                if showing.over or enough:
                    return False
        except KeyboardInterrupt:
            with contextlib.suppress(ServiceError):
                api.hide()
            raise
        return False

    def _accept(self, pairing: Pairing) -> None:
        self.store.save_keys({})
        self.store.save_pairing(pairing.device_id, pairing.owner_id, pairing.token)
        self._refused, self._damaged = None, ("", 0, 0.0)
        log.info("paired as device %s", pairing.device_id)
        try:
            self.store.save_keys(self._api.with_token(pairing.token).signing_keys())
        except ServiceError as error:  # the next check asks again
            log.info("no signing keys yet: %s", error)

    def sync(self, give_up: Callable[[], bool] = never) -> SyncResult:
        """``give_up``: whether something came up that must not wait for the end of a download."""
        pairing = self.store.pairing()
        if pairing is None:
            return NotPaired()
        api = self._api.with_token(pairing.token)
        if not self.store.trusted_keys():  # the connection broke while pairing
            self.store.save_keys(api.signing_keys())
        remote = api.latest()
        current = self.store.current()
        if remote is None:
            return NothingNew()
        if current is not None and current.package_id == remote.package_id:
            not_started = self.store.not_started()
            if not_started is not None and not_started[0] == remote.package_id:
                if remote.already_installed or self.store.refusal_told() != remote.package_id:
                    self._tell_not_started(api, *not_started)
            elif not remote.already_installed:  # an earlier report was lost, or the package came from a USB stick
                self._report(api, remote.package_id, "installed")
            return NothingNew()
        if current is not None and self.store.is_held(remote.package_id):
            if not self.store.return_told() and self._report(api, current.package_id, "installed"):
                self.store.save_return_told()
            return NothingNew()
        damaged, times, try_at = self._damaged
        if remote.package_id == self._refused or (remote.package_id == damaged and time.monotonic() < try_at):
            return NothingNew()

        data = api.download(remote.package_id, give_up)
        if remote.sha256 and hashlib.sha256(data).hexdigest() != remote.sha256:
            times = times + 1 if remote.package_id == damaged else 1
            pause = min(FIRST_PAUSE_SECONDS * 2 ** (times - QUICK_TRIES), LONGEST_PAUSE_SECONDS) if times >= QUICK_TRIES else 0
            self._damaged = remote.package_id, times, time.monotonic() + pause
            return self._fail(api, remote.package_id, "download checksum does not match")
        self._report(api, remote.package_id, "downloaded")
        try:
            installed = self.store.install(data)
        except InvalidPackageError as error:
            self._refused = remote.package_id
            return self._fail(api, remote.package_id, str(error))
        self._report(api, installed.package_id, "installed")
        log.info(
            "installed package %s (model v%s, settings v%s)",
            installed.package_id,
            installed.model_version,
            installed.config_version,
        )
        return Installed(installed.package_id)

    def import_file(self, path: Path, allow_older: bool = False) -> SyncResult:
        """Offline install from a zip the user downloaded on the website."""
        try:
            installed = self.store.install(path.read_bytes(), allow_older)
        except (InvalidPackageError, OSError) as error:
            log.warning("package %s refused: %s", path, error)
            return Failed(str(error))
        return Installed(installed.package_id)

    def _tell_not_started(self, api: ServiceApi, package_id: str, running: str) -> None:
        """It was reported as installed when its files were in place; the device works with the one before it."""
        reason = "The package did not start; the device went back to the one before it."
        if self._report(api, package_id, "failed", reason) and self._report(api, running, "installed"):
            self.store.save_refusal_told(package_id)

    def _fail(self, api: ServiceApi, package_id: str, reason: str) -> Failed:
        log.warning("package %s refused: %s", package_id, reason)
        self._report(api, package_id, "failed", reason[:500])
        return Failed(reason)

    @staticmethod
    def _report(api: ServiceApi, package_id: str, kind: str, detail: str | None = None) -> bool:
        """Reports only inform the website: a lost one must not stop the installation. "installed" is repeated by sync."""
        try:
            api.report(package_id, kind, detail)
        except ServiceError as error:
            log.info("could not report %s for package %s: %s", kind, package_id, error)
            return False
        return True
