"""The agent's folder on the device (``~/.sensepath`` by default).

```
token                device token (owner-only file)
device.json          device id and whose device it is
keys/<key id>.pem    trusted package signing keys, taken once when the device was paired
packages/<id>/       unpacked packages: the current one and the one before it (to roll back)
current.json         which package the runtime uses
history.json         install order (to know which old package to remove)
running.json         written by the runtime: the package it has loaded, which is never removed, and one that did not start
refusal.json         the package that did not start, once the website knows about it
held.json            newer packages that the person went back from (``import --older``): they do not come by themselves
connect-request.json written by the runtime when the person presses "connect"; the agent takes it away
connection.json      the answer to it: visible, paired, expired, offline or refused
```

A package is unpacked into a temporary folder and only then made current with an atomic rename,
so a power cut never leaves the runtime with half a package. Every step is flushed to the disk before the
next one: otherwise the new name could outlive a power cut and the bytes could not.
"""

from __future__ import annotations

import json
import os
import shutil
import tempfile
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from .package import InvalidPackageError, OlderPackageError, VerifiedPackage, load_trusted_keys, verify_package

KEEP_PACKAGES = 2

#: An unpacking that began longer ago than this was cut off.
STALE_SECONDS = 24 * 60 * 60

#: Somebody who pressed "connect" longer ago than this does not expect the device to be visible now.
REQUEST_SECONDS = 60


@dataclass(frozen=True)
class Pairing:
    device_id: str
    owner_id: str
    token: str


@dataclass(frozen=True)
class InstalledPackage:
    package_id: str
    owner_id: str
    model_version: int
    config_version: int
    created_at: datetime
    installed_at: str


class AgentStore:
    def __init__(self, root: Path) -> None:
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        (root / "keys").mkdir(exist_ok=True)
        (root / "packages").mkdir(exist_ok=True)

    # ---- pairing ----

    def save_pairing(self, device_id: str, owner_id: str, token: str) -> None:
        token_file = self.root / "token"
        fd = os.open(token_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(token)
        os.chmod(token_file, 0o600)
        self._write_json("device.json", {"deviceId": device_id, "ownerId": owner_id})

    def pairing(self) -> Pairing | None:
        token_file, device = self.root / "token", self._read_json("device.json")
        if device is None or "ownerId" not in device or not token_file.exists():
            return None
        return Pairing(device["deviceId"], device["ownerId"], token_file.read_text(encoding="utf-8"))

    # ---- the "connect" button, which the runtime hears ----

    def connect_asked(self) -> bool:
        return (self.root / "connect-request.json").exists()

    def take_connect_request(self) -> str | None:
        """The id to answer with, or None when nobody has pressed the button lately."""
        request = self._read_json("connect-request.json")
        (self.root / "connect-request.json").unlink(missing_ok=True)
        if not isinstance(request, dict) or not request.get("id"):
            return None
        return request["id"] if abs(time.time() - request.get("at", 0)) < REQUEST_SECONDS else None

    def answer_connect_request(self, request_id: str, state: str, name: str = "") -> None:
        self._write_json("connection.json", {"id": request_id, "state": state, "name": name})

    # ---- trusted keys ----

    def save_keys(self, pems: dict[str, str]) -> None:
        folder = self.root / "keys"
        for old in folder.glob("*.pem"):
            if old.stem not in pems:
                old.unlink()
        for key_id, pem in pems.items():
            if _safe_name(key_id):
                (folder / f"{key_id}.pem").write_text(pem, encoding="utf-8")

    def trusted_keys(self) -> dict[str, str]:
        return {p.stem: p.read_text(encoding="utf-8") for p in sorted((self.root / "keys").glob("*.pem"))}

    # ---- packages ----

    def package_dir(self, package_id: str) -> Path:
        return self.root / "packages" / package_id

    def current(self) -> InstalledPackage | None:
        data = self._read_json("current.json")
        if data is None or "createdAt" not in data:  # written by an agent that did not keep it yet
            return None
        if not self.package_dir(data["packageId"]).is_dir():  # cut off while a damaged copy was being replaced
            return None
        return InstalledPackage(
            data["packageId"],
            data["ownerId"],
            data["modelVersion"],
            data["configVersion"],
            datetime.fromisoformat(data["createdAt"]),
            data["installedAt"],
        )

    def install(self, data: bytes, allow_older: bool = False) -> InstalledPackage:
        """Verifies, unpacks and switches to the package; raises InvalidPackageError and changes nothing if it is bad."""
        verified = verify_package(data, load_trusted_keys(self.trusted_keys()))
        if not _safe_name(verified.package_id):
            raise InvalidPackageError(f"bad package id {verified.package_id!r}")
        pairing = self.pairing()
        if pairing is None or verified.owner_id != pairing.owner_id:
            raise InvalidPackageError("the package was made for another account")
        current = self.current()
        goes_back = current is not None and current.owner_id == verified.owner_id and verified.created_at < current.created_at
        if current is not None and goes_back and not allow_older:
            raise OlderPackageError(
                f"it was made on {verified.created_at:%Y-%m-%d %H:%M}, the installed one is newer "
                f"({current.created_at:%Y-%m-%d %H:%M}); to go back, use `sensepath-agent import FILE --older`"
            )
        target = self.package_dir(verified.package_id)
        if not _holds(target, verified):
            self._unpack(verified, target)
        installed = InstalledPackage(
            verified.package_id,
            verified.owner_id,
            verified.model_version,
            verified.config_version,
            verified.created_at,
            datetime.now(UTC).isoformat(),
        )
        self._write_json(
            "current.json",
            {
                "packageId": installed.package_id,
                "ownerId": installed.owner_id,
                "modelVersion": installed.model_version,
                "configVersion": installed.config_version,
                "createdAt": installed.created_at.isoformat(),
                "installedAt": installed.installed_at,
                "path": str(target),
            },
        )
        held = [*self._held(), current.package_id] if current is not None and goes_back else []
        self._write_json("held.json", {"packages": held, "told": False})
        self._remember(installed.package_id)
        return installed

    def _held(self) -> list[str]:
        note = self._read_json("held.json")
        packages = note.get("packages") if isinstance(note, dict) else None
        return packages if isinstance(packages, list) else []

    def is_held(self, package_id: str) -> bool:
        return package_id in self._held()

    def return_told(self) -> bool:
        """Whether the website knows that the device works with an older package."""
        note = self._read_json("held.json")
        return isinstance(note, dict) and bool(note.get("told"))

    def save_return_told(self) -> None:
        self._write_json("held.json", {"packages": self._held(), "told": True})

    def _unpack(self, verified: VerifiedPackage, target: Path) -> None:
        packages = self.root / "packages"
        staging = Path(tempfile.mkdtemp(prefix=".incoming-", dir=packages))
        damaged = staging.with_name(staging.name + "-old")
        try:
            for name, content in verified.files.items():
                path = staging / name
                path.parent.mkdir(parents=True, exist_ok=True)
                _write_through(path, content)
            for folder in sorted((p for p in staging.rglob("*") if p.is_dir()), reverse=True):
                _flush_folder(folder)
            _flush_folder(staging)
            if target.exists():
                os.replace(target, damaged)
            os.replace(staging, target)
            _flush_folder(packages)
        except BaseException:
            if damaged.exists() and not target.exists():
                os.replace(damaged, target)  # some of it may still work
            shutil.rmtree(staging, ignore_errors=True)
            raise
        shutil.rmtree(damaged, ignore_errors=True)

    def _remember(self, package_id: str) -> None:
        """Keeps the newest packages (install order is in history.json); older folders are removed."""
        history = self._read_json("history.json") or []
        history = [p for p in history if p != package_id] + [package_id]
        kept = history[-KEEP_PACKAGES:]
        self._write_json("history.json", kept)
        running = self._read_json("running.json")
        if isinstance(running, dict):
            kept = [*kept, running.get("packageId")]
        for folder in (self.root / "packages").iterdir():
            unneeded = _is_stale(folder) if folder.name.startswith(".") else folder.name not in kept
            if folder.is_dir() and unneeded:
                shutil.rmtree(folder, ignore_errors=True)

    def not_started(self) -> tuple[str, str] | None:
        """The package that the runtime could not start, and the one that it runs instead."""
        note = self._read_json("running.json")
        if not isinstance(note, dict) or not note.get("refused") or not note.get("packageId"):
            return None
        return note["refused"], note["packageId"]

    def refusal_told(self) -> str | None:
        """Only what this pairing told: after a new one the website has a new record that knows nothing."""
        note, pairing = self._read_json("refusal.json"), self.pairing()
        if not isinstance(note, dict) or pairing is None or note.get("deviceId") != pairing.device_id:
            return None
        return note.get("packageId")

    def save_refusal_told(self, package_id: str) -> None:
        pairing = self.pairing()
        self._write_json("refusal.json", {"packageId": package_id, "deviceId": pairing.device_id if pairing else None})

    def _read_json(self, name: str) -> dict | list | None:
        """None when the file is missing or damaged (a full disk, a power cut): the next sync writes it again."""
        try:
            return json.loads((self.root / name).read_text(encoding="utf-8"))
        except (FileNotFoundError, ValueError):
            return None

    def _write_json(self, name: str, value: dict | list) -> None:
        tmp = self.root / f".{name}.tmp"
        _write_through(tmp, json.dumps(value, ensure_ascii=False, indent=2).encode("utf-8"))
        _replace(tmp, self.root / name)
        _flush_folder(self.root)


def _replace(new: Path, old: Path) -> None:
    """Windows refuses while the other program is reading the old file, which takes it a moment."""
    for _ in range(20):
        try:
            os.replace(new, old)
            return
        except PermissionError:
            time.sleep(0.05)
    os.replace(new, old)


def _holds(folder: Path, package: VerifiedPackage) -> bool:
    try:
        return all((folder / name).read_bytes() == content for name, content in package.files.items())
    except OSError:
        return False


def _is_stale(folder: Path) -> bool:
    return time.time() - folder.stat().st_mtime > STALE_SECONDS


def _write_through(path: Path, content: bytes) -> None:
    with path.open("wb") as f:
        f.write(content)
        f.flush()
        os.fsync(f.fileno())


def _flush_folder(folder: Path) -> None:
    """Which names are in the folder; the files are flushed on their own."""
    if os.name != "posix":  # Windows cannot open a folder like this
        return
    fd = os.open(folder, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _safe_name(value: str) -> bool:
    return bool(value) and all(ch.isalnum() or ch in "-_" for ch in value)
