import hashlib
import io
import json
import zipfile
from datetime import UTC, datetime

import pytest
from helpers import BLOB, CONFIG, ONNX, MemoryStorage, request

from sensepath_packager.package import InvalidPackageError, build_package, verify_package
from sensepath_packager.signing import Signer, generate_private_key_pem

NOW = datetime(2026, 12, 10, 12, 0, tzinfo=UTC)


@pytest.fixture(scope="module")
def signer() -> Signer:
    return Signer.from_pem(generate_private_key_pem())


def entries(data: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return {name: z.read(name) for name in z.namelist()}


def test_package_holds_model_labels_config_manifest_and_signature(signer):
    files = entries(build_package(request(), MemoryStorage(), signer, NOW))

    assert sorted(files) == [
        "config.json",
        "labels.json",
        "manifest.json",
        "manifest.sig",
        "model/detector.blob",
        "model/detector.onnx",
    ]
    assert files["model/detector.onnx"] == ONNX
    assert files["model/detector.blob"] == BLOB
    assert json.loads(files["labels.json"]) == ["keys", "uah-500"]
    assert json.loads(files["config.json"]) == CONFIG


def test_manifest_describes_the_package_and_hashes_every_file(signer):
    files = entries(build_package(request(), MemoryStorage(), signer, NOW))
    manifest = json.loads(files["manifest.json"])

    assert manifest["format"] == 1
    assert manifest["packageId"] == request().package_id
    assert manifest["createdAt"] == "2026-12-10T12:00:00Z"
    assert manifest["keyId"] == signer.key_id
    assert manifest["configVersion"] == 4
    assert manifest["model"] == {
        "id": request().model_id,
        "version": 3,
        "labels": ["keys", "uah-500"],
        "onnx": "model/detector.onnx",
        "blob": "model/detector.blob",
    }
    listed = {f["path"]: f for f in manifest["files"]}
    assert sorted(listed) == ["config.json", "labels.json", "model/detector.blob", "model/detector.onnx"]
    for path, entry in listed.items():
        assert entry["sha256"] == hashlib.sha256(files[path]).hexdigest()
        assert entry["size"] == len(files[path])


def test_package_without_blob_runs_on_onnx_only(signer):
    files = entries(build_package(request(blob=False), MemoryStorage(), signer, NOW))

    assert "model/detector.blob" not in files
    assert json.loads(files["manifest.json"])["model"]["blob"] is None


def test_same_request_gives_the_same_bytes(signer):
    storage = MemoryStorage()

    assert build_package(request(), storage, signer, NOW) == build_package(request(), storage, signer, NOW)


def test_a_built_package_verifies(signer):
    data = build_package(request(), MemoryStorage(), signer, NOW)

    manifest = verify_package(data, {signer.key_id: signer.public_key_b64})

    assert manifest["packageId"] == request().package_id


def test_a_changed_file_fails_verification(signer):
    files = entries(build_package(request(), MemoryStorage(), signer, NOW))
    files["config.json"] = b'{"language":"en"}'
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name, content in files.items():
            z.writestr(name, content)

    with pytest.raises(InvalidPackageError, match="config.json"):
        verify_package(out.getvalue(), {signer.key_id: signer.public_key_b64})


def test_an_unknown_key_fails_verification(signer):
    data = build_package(request(), MemoryStorage(), signer, NOW)
    other = Signer.from_pem(generate_private_key_pem())

    with pytest.raises(InvalidPackageError, match="key"):
        verify_package(data, {other.key_id: other.public_key_b64})


def test_a_forged_manifest_fails_verification(signer):
    files = entries(build_package(request(), MemoryStorage(), signer, NOW))
    manifest = json.loads(files["manifest.json"])
    manifest["configVersion"] = 99
    files["manifest.json"] = json.dumps(manifest).encode()
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name, content in files.items():
            z.writestr(name, content)

    with pytest.raises(InvalidPackageError, match="signature"):
        verify_package(out.getvalue(), {signer.key_id: signer.public_key_b64})


def test_not_a_zip_fails_verification(signer):
    with pytest.raises(InvalidPackageError):
        verify_package(b"not a zip", {signer.key_id: signer.public_key_b64})


def test_missing_model_is_reported(signer):
    with pytest.raises(FileNotFoundError, match="model.onnx"):
        build_package(request(onnx_key="jobs/j1/model.onnx-gone"), MemoryStorage(), signer, NOW)


@pytest.mark.parametrize("config_json", ["", "not json", "[1, 2]"])
def test_config_must_be_a_json_object(signer, config_json):
    with pytest.raises(ValueError, match="config"):
        build_package(request(config_json=config_json), MemoryStorage(), signer, NOW)


def test_model_needs_labels(signer):
    with pytest.raises(ValueError, match="labels"):
        build_package(request(labels=()), MemoryStorage(), signer, NOW)
