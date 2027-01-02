"""Checks a package from the service before anything in it is used.

Same format as the packager writes (service/packager/README.md): ``manifest.json`` lists a SHA-256
for every other file and ``manifest.sig`` is its Ed25519 signature. A package passes only when the
signature is from a trusted key, every listed file matches, and nothing unlisted is inside.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import logging
import zipfile
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from pathlib import PurePosixPath

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

log = logging.getLogger(__name__)

MANIFEST = "manifest.json"
SIGNATURE = "manifest.sig"
#: 2 is the same package with a detector that describes itself; the runtime beside this agent reads it.
SUPPORTED_FORMATS = (1, 2)


class InvalidPackageError(Exception):
    """The package is damaged, changed after signing, or signed by a key this device does not trust."""


class OlderPackageError(InvalidPackageError):
    """The package is genuine but older than the installed one."""


@dataclass(frozen=True)
class VerifiedPackage:
    package_id: str
    owner_id: str
    #: When the owner asked for the package.
    created_at: datetime
    model_id: str
    model_version: int
    labels: tuple[str, ...]
    config_version: int
    has_blob: bool
    files: dict[str, bytes]


def load_trusted_keys(pems: Mapping[str, str]) -> dict[str, Ed25519PublicKey]:
    """Key id -> public key; a key that cannot be read is skipped (and logged), not fatal."""
    keys: dict[str, Ed25519PublicKey] = {}
    for key_id, pem in pems.items():
        try:
            key = serialization.load_pem_public_key(pem.encode())
        except (ValueError, TypeError):
            log.warning("signing key %s cannot be read; skipped", key_id)
            continue
        if isinstance(key, Ed25519PublicKey):
            keys[key_id] = key
        else:
            log.warning("signing key %s is not Ed25519; skipped", key_id)
    return keys


def verify_package(data: bytes, trusted: Mapping[str, Ed25519PublicKey]) -> VerifiedPackage:
    try:
        return _verify(data, trusted)
    except InvalidPackageError:
        raise
    except Exception as error:  # zipfile, zlib and a manifest of another shape have a dozen ways to fail on damaged bytes
        raise InvalidPackageError(f"the package is damaged: {error!r}") from error


def _verify(data: bytes, trusted: Mapping[str, Ed25519PublicKey]) -> VerifiedPackage:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            files = {name: archive.read(name) for name in archive.namelist() if not name.endswith("/")}
    except (zipfile.BadZipFile, OSError) as error:
        raise InvalidPackageError(f"not a package zip: {error}") from error

    for name in files:
        path = PurePosixPath(name)
        if path.is_absolute() or ".." in path.parts or "\\" in name:
            raise InvalidPackageError(f"unsafe path in package: {name}")

    if MANIFEST not in files or SIGNATURE not in files:
        raise InvalidPackageError("the package has no signed manifest")
    try:
        manifest = json.loads(files[MANIFEST])
        signature = base64.b64decode(files[SIGNATURE], validate=True)
    except ValueError as error:
        raise InvalidPackageError(f"the manifest cannot be read: {error}") from error

    key_id = str(manifest.get("keyId"))
    key = trusted.get(key_id)
    if key is None:
        raise InvalidPackageError(f"signed by an unknown key {key_id!r}; if SensePath has a new key, pair the device again")
    try:
        key.verify(signature, files[MANIFEST])
    except InvalidSignature as error:
        raise InvalidPackageError("the manifest signature does not match") from error

    if manifest.get("format") not in SUPPORTED_FORMATS:
        raise InvalidPackageError(f"package format {manifest.get('format')!r} is not supported by this agent")

    listed = {entry["path"]: entry for entry in manifest.get("files", [])}
    for path, entry in listed.items():
        content = files.get(path)
        if content is None or hashlib.sha256(content).hexdigest() != entry["sha256"]:
            raise InvalidPackageError(f"{path} is missing or was changed")
    extra = set(files) - set(listed) - {MANIFEST, SIGNATURE}
    if extra:
        raise InvalidPackageError(f"unlisted files in package: {', '.join(sorted(extra))}")

    try:
        created_at = datetime.fromisoformat(manifest["createdAt"])
    except (KeyError, TypeError, ValueError) as error:
        raise InvalidPackageError("the manifest does not say when the package was made") from error
    if created_at.tzinfo is None:
        raise InvalidPackageError("the manifest does not say in which time zone the package was made")

    model = manifest.get("model", {})
    return VerifiedPackage(
        package_id=str(manifest["packageId"]),
        owner_id=str(manifest.get("ownerId")),
        created_at=created_at,
        model_id=str(model.get("id", "")),
        model_version=int(model.get("version", 0)),
        labels=tuple(model.get("labels", [])),
        config_version=int(manifest.get("configVersion", 0)),
        has_blob=bool(model.get("blob")),
        files=files,
    )
