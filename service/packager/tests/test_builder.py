import hashlib
from datetime import UTC, datetime

from helpers import MemoryStorage, request

from sensepath_packager.builder import Built, Failed, PackageBuilder
from sensepath_packager.package import verify_package
from sensepath_packager.signing import Signer, generate_private_key_pem

SIGNER = Signer.from_pem(generate_private_key_pem())


def builder(storage: MemoryStorage) -> PackageBuilder:
    return PackageBuilder(storage, SIGNER, "device-packages", clock=lambda: datetime(2026, 12, 10, tzinfo=UTC))


def test_builds_uploads_and_describes_the_zip():
    storage = MemoryStorage()

    result = builder(storage).build(request())

    assert isinstance(result, Built)
    assert result.bucket == "device-packages"
    assert result.key == f"packages/{request().package_id}.zip"
    data = storage.objects[("device-packages", result.key)]
    assert storage.content_types[("device-packages", result.key)] == "application/zip"
    assert result.size_bytes == len(data)
    assert result.sha256 == hashlib.sha256(data).hexdigest()
    assert result.key_id == SIGNER.key_id
    verify_package(data, {SIGNER.key_id: SIGNER.public_key_b64})


def test_missing_model_file_fails_the_package():
    result = builder(MemoryStorage()).build(request(onnx_key="jobs/gone/model.onnx"))

    assert isinstance(result, Failed)
    assert "jobs/gone/model.onnx" in result.reason


def test_bad_config_fails_the_package():
    result = builder(MemoryStorage()).build(request(config_json="nope"))

    assert isinstance(result, Failed)
    assert "config" in result.reason


def test_publishes_the_public_key_for_devices():
    storage = MemoryStorage()

    key = builder(storage).publish_public_key()

    assert key == f"keys/{SIGNER.key_id}.pem"
    assert storage.objects[("device-packages", key)] == SIGNER.public_key_pem
