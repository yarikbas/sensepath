"""Builds packages the way the packager does (service/packager/src/sensepath_packager/package.py)."""

import base64
import hashlib
import io
import json
import zipfile

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

CONFIG = {"language": "uk", "volume": 80}


class Key:
    def __init__(self) -> None:
        self.private = Ed25519PrivateKey.generate()
        raw = self.private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.key_id = hashlib.sha256(raw).hexdigest()[:16]
        self.pem = (
            self.private.public_key()
            .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
            .decode()
        )


OWNER = "o1"


def package(
    key: Key,
    package_id: str = "p1",
    blob: bool = True,
    tamper: dict[str, bytes] | None = None,
    owner: str = OWNER,
    created_at: str = "2026-12-10T12:00:00Z",
    package_format: int = 1,
) -> bytes:
    content = {
        "model/detector.onnx": b"onnx-bytes",
        "labels.json": json.dumps(["keys", "uah-500"]).encode(),
        "config.json": json.dumps(CONFIG).encode(),
    }
    if blob:
        content["model/detector.blob"] = b"blob-bytes"
    manifest = {
        "format": package_format,
        "packageId": package_id,
        "ownerId": owner,
        "createdAt": created_at,
        "keyId": key.key_id,
        "model": {
            "id": "m1",
            "version": 3,
            "labels": ["keys", "uah-500"],
            "onnx": "model/detector.onnx",
            "blob": "model/detector.blob" if blob else None,
        },
        "configVersion": 2,
        "files": [{"path": p, "sha256": hashlib.sha256(d).hexdigest(), "size": len(d)} for p, d in sorted(content.items())],
    }
    manifest_bytes = json.dumps(manifest, indent=2).encode()
    content["manifest.json"] = manifest_bytes
    content["manifest.sig"] = base64.b64encode(key.private.sign(manifest_bytes))
    content.update(tamper or {})
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for path, data in content.items():
            z.writestr(path, data)
    return out.getvalue()


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
