"""The device package: one zip the wearable can check and run offline.

```
manifest.json         what is inside, with a SHA-256 for every other file
manifest.sig          base64 Ed25519 signature of manifest.json
model/detector.onnx   the detector (runs anywhere)
model/detector.blob   the same detector compiled for the OAK camera (when training made one)
labels.json           class keys in the detector's output order
config.json           the user's device settings (language, voice, joystick, ...)
personal.json         the user's own things ("мої ключі"): name, class and reference photos (only when there are any)
personal/<id>/<n>.jpg reference photos the device compares a found object with
```

The zip is built byte-for-byte the same for the same request, so a retry uploads an identical file.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import zipfile
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

from .signing import Signer, verify

FORMAT = 1
MANIFEST = "manifest.json"
SIGNATURE = "manifest.sig"
ONNX_PATH = "model/detector.onnx"
BLOB_PATH = "model/detector.blob"
PERSONAL_PATH = "personal.json"
# Fixed timestamp inside the zip so the bytes do not depend on when it was built.
_ZIP_TIME = (2020, 1, 1, 0, 0, 0)


class SourceFiles(Protocol):
    def get(self, bucket: str, key: str) -> bytes: ...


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
    personal_items: tuple[PersonalItem, ...] = ()


class InvalidPackageError(Exception):
    """The zip is damaged, changed after signing, or signed by a key the device does not trust."""


def build_package(request: PackageRequest, files: SourceFiles, signer: Signer, now: datetime) -> bytes:
    if not request.labels:
        raise ValueError("The model has no labels")
    config = _config(request.config_json)
    content: dict[str, bytes] = {
        ONNX_PATH: files.get(request.bucket, request.onnx_key),
        "labels.json": _json(list(request.labels)),
        "config.json": _json(config),
    }
    if request.blob_key:
        content[BLOB_PATH] = files.get(request.bucket, request.blob_key)
    if request.personal_items:
        content[PERSONAL_PATH] = _json(_add_personal(request.personal_items, files, content))

    manifest = {
        "format": FORMAT,
        "packageId": request.package_id,
        "ownerId": request.owner_id,
        "createdAt": now.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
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
        "files": [
            {"path": path, "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)}
            for path, data in sorted(content.items())
        ],
    }
    manifest_bytes = _json(manifest)
    content[MANIFEST] = manifest_bytes
    content[SIGNATURE] = base64.b64encode(signer.sign(manifest_bytes))

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(content):
            info = zipfile.ZipInfo(path, date_time=_ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, content[path])
    return out.getvalue()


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


def _add_personal(items: tuple[PersonalItem, ...], files: SourceFiles, content: dict[str, bytes]) -> list[dict[str, Any]]:
    listed = []
    for item in sorted(items, key=lambda i: i.item_id):
        if not _SAFE_ID.match(item.item_id):
            raise ValueError(f"Personal item id {item.item_id!r} cannot be a folder name")
        photos = []
        for n, key in enumerate(item.photo_keys, start=1):
            path = f"personal/{item.item_id}/{n}.jpg"
            content[path] = files.get(item.bucket, key)
            photos.append(path)
        listed.append({"id": item.item_id, "name": item.name, "classKey": item.class_key, "photos": photos})
    return listed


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
