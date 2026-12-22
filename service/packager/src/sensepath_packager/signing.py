"""Ed25519 signing of package manifests.

The private key comes from the cluster secret ``packager-signing`` (PEM, PKCS#8). Devices know the
public key and refuse a package whose ``manifest.sig`` does not match ``manifest.json``.
"""

from __future__ import annotations

import base64
import hashlib

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey


class Signer:
    def __init__(self, key: Ed25519PrivateKey) -> None:
        self._key = key
        raw = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.public_key_b64 = base64.b64encode(raw).decode()
        # Short id so a device can keep several trusted keys (key rotation) and pick the right one.
        self.key_id = hashlib.sha256(raw).hexdigest()[:16]
        self.public_key_pem = key.public_key().public_bytes(
            serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
        )

    @classmethod
    def from_pem(cls, pem: bytes) -> Signer:
        try:
            key = serialization.load_pem_private_key(pem, password=None)
        except (ValueError, TypeError) as error:
            raise ValueError(f"Signing key is not a readable PEM private key: {error}") from error
        if not isinstance(key, Ed25519PrivateKey):
            raise ValueError("Signing key must be an Ed25519 key")
        return cls(key)

    def sign(self, data: bytes) -> bytes:
        return self._key.sign(data)


def verify(public_key_b64: str, data: bytes, signature: bytes) -> bool:
    try:
        Ed25519PublicKey.from_public_bytes(base64.b64decode(public_key_b64)).verify(signature, data)
        return True
    except (InvalidSignature, ValueError):
        return False


def generate_private_key_pem() -> bytes:
    return Ed25519PrivateKey.generate().private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )


def print_new_key() -> None:
    """``packager-keygen``: prints a new private key (for a cloud secret; the local cluster makes its own)."""
    print(generate_private_key_pem().decode(), end="")
