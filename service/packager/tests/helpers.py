"""Shared test data: a package request like devices sends and an in-memory storage."""

import json

from sensepath_packager.package import PackageRequest

ONNX = b"\x08\x07onnx-model-bytes"
BLOB = b"blob-for-oak"
CONFIG = {"language": "uk", "speechRate": 1.0, "activeClasses": ["keys", "uah-500"], "uncertaintyFormat": "words"}


def request(blob: bool = True, config: dict | None = None, **overrides) -> PackageRequest:
    values = {
        "package_id": "7f1c2e3a-0000-4000-8000-000000000001",
        "owner_id": "11111111-2222-3333-4444-555555555555",
        "model_id": "9a9a9a9a-0000-4000-8000-000000000002",
        "model_version": 3,
        "labels": ("keys", "uah-500"),
        "bucket": "training-artifacts",
        "onnx_key": "jobs/j1/model.onnx",
        "blob_key": "jobs/j1/model.blob" if blob else "",
        "config_json": json.dumps(config if config is not None else CONFIG),
        "config_version": 4,
    }
    values.update(overrides)
    return PackageRequest(**values)


class MemoryStorage:
    def __init__(self) -> None:
        self.objects: dict[tuple[str, str], bytes] = {
            ("training-artifacts", "jobs/j1/model.onnx"): ONNX,
            ("training-artifacts", "jobs/j1/model.blob"): BLOB,
        }
        self.content_types: dict[tuple[str, str], str] = {}

    def get(self, bucket: str, key: str) -> bytes:
        try:
            return self.objects[(bucket, key)]
        except KeyError:
            raise FileNotFoundError(f"{bucket}/{key}") from None

    def put(self, bucket: str, key: str, data: bytes, content_type: str) -> None:
        self.objects[(bucket, key)] = data
        self.content_types[(bucket, key)] = content_type
