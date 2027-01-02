"""The device package: one zip the wearable can check and run offline.

```
manifest.json         what is inside, with a SHA-256 for every other file
manifest.sig          base64 Ed25519 signature of manifest.json
model/detector.onnx   the detector (runs anywhere)
model/detector.blob   the same detector compiled for the OAK camera (when training made one)
labels.json           class keys in the detector's output order
names.json            what the device calls the classes: key -> name (only when some are known)
config.json           the user's device settings (language, voice, joystick, ...)
personal.json         the user's own things ("мої ключі"): name, class and reference photos (only when there are any)
personal/<id>/<n>.jpg reference photos the device compares a found object with (.png for a PNG)
specialists/own-things.onnx  looks closer at what the detector has found (only when there are own things or a head for it)
specialists/strangers/ other things of those kinds, to compare with, and their authors (only for kinds we have pictures of)
```

The zip is built byte-for-byte the same for the same request, so a retry uploads an identical file.
Files go from the storage into the zip in small pieces: a package with many photos must not fill the memory.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import logging
import re
import zipfile
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from itertools import chain
from typing import Any, BinaryIO, Protocol

from .signing import Signer, verify
from .specialists import Specialist

log = logging.getLogger(__name__)

FORMAT = 1
# The detector is not YOLOX but describes itself. A device that knows only format 1 refuses it and keeps the package it has.
FORMAT_WITH_DESCRIBED_DETECTOR = 2
# The key of that description in the metadata of the model (device/runtime, ready_boxes.py).
_DESCRIBED = b"sensepath.detector"
MANIFEST = "manifest.json"
SIGNATURE = "manifest.sig"
ONNX_PATH = "model/detector.onnx"
BLOB_PATH = "model/detector.blob"
NAMES_PATH = "names.json"
PERSONAL_PATH = "personal.json"
# Keeps one request from filling the disk; the device has to download and unpack it, too.
MAX_CONTENT_BYTES = 1 << 30
# Fixed timestamp inside the zip so the bytes do not depend on when it was built.
_ZIP_TIME = (2020, 1, 1, 0, 0, 0)
_PNG = b"\x89PNG"


class SourceFiles(Protocol):
    def read(self, bucket: str, key: str) -> Iterator[bytes]: ...


@dataclass(frozen=True)
class PersonalItem:
    item_id: str
    name: str
    class_key: str
    bucket: str
    photo_keys: tuple[str, ...]


_SAFE_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")


@dataclass(frozen=True)
class PackageRequest:
    package_id: str
    owner_id: str
    model_id: str
    model_version: int
    labels: tuple[str, ...]
    bucket: str
    onnx_key: str
    blob_key: str
    config_json: str
    config_version: int
    requested_at: datetime
    class_names: Mapping[str, str] = field(default_factory=dict)
    personal_items: tuple[PersonalItem, ...] = ()


class InvalidPackageError(Exception):
    """The zip is damaged, changed after signing, or signed by a key the device does not trust."""


class _PackageWriter:
    """Adds files to the zip piece by piece and remembers their hashes for the manifest."""

    def __init__(self, archive: zipfile.ZipFile) -> None:
        self._archive = archive
        self._left = MAX_CONTENT_BYTES
        self.files: list[dict[str, Any]] = []

    def add(self, path: str, pieces: Iterable[bytes]) -> None:
        digest = hashlib.sha256()
        size = 0
        with self._archive.open(_entry(path), "w") as entry:
            for piece in pieces:
                size += len(piece)
                if size > self._left:
                    raise ValueError(f"The package would be larger than {MAX_CONTENT_BYTES >> 20} MB")
                digest.update(piece)
                entry.write(piece)
        self._left -= size
        self.files.append({"path": path, "sha256": digest.hexdigest(), "size": size})

    def sign(self, manifest: dict[str, Any], signer: Signer) -> None:
        content = _json(manifest)
        self._archive.writestr(_entry(MANIFEST), content)
        self._archive.writestr(_entry(SIGNATURE), base64.b64encode(signer.sign(content)))


def build_package(
    request: PackageRequest, files: SourceFiles, signer: Signer, out: BinaryIO, own_things: Specialist | None = None
) -> None:
    """Writes the zip to ``out``. ``own_things`` is the model that recognises the personal items, if there are any."""
    if not request.labels:
        raise ValueError("The model has no labels")
    config = _config(request.config_json)
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        package = _PackageWriter(archive)
        package.add("config.json", [_json(config)])
        package.add("labels.json", [_json(list(request.labels))])
        if request.class_names:
            package.add(NAMES_PATH, [_json(dict(sorted(request.class_names.items())))])
        # A detector whose head was fitted to this very model leaves the names to it (ml-worker writes the head).
        detector = _Search(files.read(request.bucket, request.onnx_key), own_things.digest().encode() if own_things else None)
        described = _Search(detector, _DESCRIBED)
        package.add(ONNX_PATH, described)
        if request.blob_key:
            package.add(BLOB_PATH, files.read(request.bucket, request.blob_key))
        if request.personal_items:
            package.add(PERSONAL_PATH, [_json(_add_personal(request.personal_items, files, package))])
        specialists = []
        if own_things and (detector.found or request.personal_items):
            package.add(own_things.packed_path, own_things.read())
        if own_things and detector.found:
            specialists.append(own_things.describe_naming())
        if own_things and request.personal_items:
            specialists.append(_add_own_things(own_things, {item.class_key for item in request.personal_items}, package))

        manifest = {
            "format": FORMAT_WITH_DESCRIBED_DETECTOR if described.found else FORMAT,
            "packageId": request.package_id,
            "ownerId": request.owner_id,
            # The device compares it to refuse an older package, and it does not change when the zip is built again.
            "createdAt": request.requested_at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "keyId": signer.key_id,
            "model": {
                "id": request.model_id,
                "version": request.model_version,
                "labels": list(request.labels),
                "onnx": ONNX_PATH,
                "blob": BLOB_PATH if request.blob_key else None,
            },
            "configVersion": request.config_version,
            "personal": PERSONAL_PATH if request.personal_items else None,
            "specialists": specialists,
            "files": sorted(package.files, key=lambda f: f["path"]),
        }
        package.sign(manifest, signer)


def verify_package(data: bytes, trusted_keys: Mapping[str, str]) -> dict[str, Any]:
    """Checks the signature and every file hash; returns the manifest. ``trusted_keys``: key id -> base64 public key."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            files = {name: archive.read(name) for name in archive.namelist()}
    except (zipfile.BadZipFile, OSError) as error:
        raise InvalidPackageError(f"Not a package zip: {error}") from error
    if MANIFEST not in files or SIGNATURE not in files:
        raise InvalidPackageError("The package has no signed manifest")
    try:
        manifest = json.loads(files[MANIFEST])
        signature = base64.b64decode(files[SIGNATURE], validate=True)
    except ValueError as error:
        raise InvalidPackageError(f"The manifest cannot be read: {error}") from error
    public_key = trusted_keys.get(str(manifest.get("keyId")))
    if public_key is None:
        raise InvalidPackageError(f"The package is signed by an unknown key {manifest.get('keyId')!r}")
    if not verify(public_key, files[MANIFEST], signature):
        raise InvalidPackageError("The manifest signature does not match")
    for entry in manifest.get("files", []):
        content = files.get(entry["path"])
        if content is None or hashlib.sha256(content).hexdigest() != entry["sha256"]:
            raise InvalidPackageError(f"{entry['path']} is missing or was changed")
    return manifest


def _add_personal(items: tuple[PersonalItem, ...], files: SourceFiles, package: _PackageWriter) -> list[dict[str, Any]]:
    listed = []
    for item in sorted(items, key=lambda i: i.item_id):
        if not _SAFE_ID.match(item.item_id):
            raise ValueError(f"Personal item id {item.item_id!r} cannot be a folder name")
        photos = []
        for n, key in enumerate(item.photo_keys, start=1):
            photo = files.read(item.bucket, key)
            try:
                start = next(photo, b"")
            except FileNotFoundError:
                # The others still show the thing, and the rest of the package has nothing to do with it.
                log.warning("photo %s of the personal item %s is lost", key, item.item_id)
                continue
            path = f"personal/{item.item_id}/{n}.{'png' if start.startswith(_PNG) else 'jpg'}"
            package.add(path, chain((start,), photo))
            photos.append(path)
        listed.append({"id": item.item_id, "name": item.name, "classKey": item.class_key, "photos": photos})
    return listed


def _add_own_things(model: Specialist, kinds: set[str], package: _PackageWriter) -> dict[str, Any]:
    described = model.describe()
    if model.strangers and (listed := model.strangers.of(kinds)):
        for path, content in model.strangers.files(listed):
            package.add(path, [content])
        described["strangers"] = model.strangers.describe()
    return described


class _Search:
    """Hands the pieces of a file on and says afterwards whether some bytes were in it."""

    def __init__(self, pieces: Iterable[bytes], wanted: bytes | None) -> None:
        self._pieces = pieces
        self._wanted = wanted
        self.found = False

    def __iter__(self) -> Iterator[bytes]:
        end = b""
        for piece in self._pieces:
            if self._wanted and not self.found:
                seen = end + piece
                self.found = self._wanted in seen
                end = seen[-len(self._wanted) :]
            yield piece


def _entry(path: str) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(path, date_time=_ZIP_TIME)
    info.compress_type = zipfile.ZIP_DEFLATED
    return info


def _config(config_json: str) -> dict[str, Any]:
    try:
        config = json.loads(config_json)
    except ValueError as error:
        raise ValueError(f"The device config is not JSON: {error}") from error
    if not isinstance(config, dict):
        raise ValueError("The device config must be a JSON object")
    return config


def _json(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, indent=2, sort_keys=False).encode()
