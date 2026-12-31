import hashlib
import io
import json
import tracemalloc
import zipfile

import pytest
from helpers import BLOB, CONFIG, ONNX, MemoryStorage, request

from sensepath_packager.package import InvalidPackageError, build_package, verify_package
from sensepath_packager.signing import Signer, generate_private_key_pem


@pytest.fixture(scope="module")
def signer() -> Signer:
    return Signer.from_pem(generate_private_key_pem())


def built(request, storage, signer) -> bytes:
    out = io.BytesIO()
    build_package(request, storage, signer, out)
    return out.getvalue()


def entries(data: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return {name: z.read(name) for name in z.namelist()}


def test_package_holds_model_labels_config_manifest_and_signature(signer):
    files = entries(built(request(), MemoryStorage(), signer))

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
    files = entries(built(request(), MemoryStorage(), signer))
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


def test_a_detector_that_older_devices_cannot_read_gets_the_next_format(signer):
    storage = MemoryStorage()
    storage.objects["training-artifacts", "jobs/j1/model.onnx"] = ONNX + b'sensepath.detector{"kind": "boxes", "size": 384}'

    files = entries(built(request(blob=False), storage, signer))

    assert json.loads(files["manifest.json"])["format"] == 2


def test_package_without_blob_runs_on_onnx_only(signer):
    files = entries(built(request(blob=False), MemoryStorage(), signer))

    assert "model/detector.blob" not in files
    assert json.loads(files["manifest.json"])["model"]["blob"] is None


def test_same_request_gives_the_same_bytes(signer):
    storage = MemoryStorage()

    assert built(request(), storage, signer) == built(request(), storage, signer)


def test_a_built_package_verifies(signer):
    data = built(request(), MemoryStorage(), signer)

    manifest = verify_package(data, {signer.key_id: signer.public_key_b64})

    assert manifest["packageId"] == request().package_id


def test_a_changed_file_fails_verification(signer):
    files = entries(built(request(), MemoryStorage(), signer))
    files["config.json"] = b'{"language":"en"}'
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name, content in files.items():
            z.writestr(name, content)

    with pytest.raises(InvalidPackageError, match="config.json"):
        verify_package(out.getvalue(), {signer.key_id: signer.public_key_b64})


def test_an_unknown_key_fails_verification(signer):
    data = built(request(), MemoryStorage(), signer)
    other = Signer.from_pem(generate_private_key_pem())

    with pytest.raises(InvalidPackageError, match="key"):
        verify_package(data, {other.key_id: other.public_key_b64})


def test_a_forged_manifest_fails_verification(signer):
    files = entries(built(request(), MemoryStorage(), signer))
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
        built(request(onnx_key="jobs/j1/model.onnx-gone"), MemoryStorage(), signer)


@pytest.mark.parametrize("config_json", ["", "not json", "[1, 2]"])
def test_config_must_be_a_json_object(signer, config_json):
    with pytest.raises(ValueError, match="config"):
        built(request(config_json=config_json), MemoryStorage(), signer)


def test_model_needs_labels(signer):
    with pytest.raises(ValueError, match="labels"):
        built(request(labels=()), MemoryStorage(), signer)


def test_big_photos_do_not_fill_the_memory(signer, tmp_path):
    class BigFiles(MemoryStorage):
        def read(self, bucket, key):
            for _ in range(300):
                yield bytes(1 << 20)

    tracemalloc.start()
    with (tmp_path / "package.zip").open("wb") as out:
        build_package(request(), BigFiles(), signer, out)
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert peak < 20 << 20


def test_a_package_has_a_size_limit(signer, monkeypatch):
    monkeypatch.setattr("sensepath_packager.package.MAX_CONTENT_BYTES", len(ONNX) + 1)

    with pytest.raises(ValueError, match="larger than"):
        built(request(), MemoryStorage(), signer)


def test_personal_items_bring_their_photos_and_a_list(signer):
    from sensepath_packager.package import PersonalItem

    storage = MemoryStorage()
    storage.objects[("datasets", "d1/1.clean.jpg")] = b"photo-1"
    storage.objects[("datasets", "d1/2.clean.jpg")] = b"photo-2"
    item = PersonalItem("i1", "мої ключі", "keys", "datasets", ("d1/1.clean.jpg", "d1/2.clean.jpg"))

    files = entries(built(request(personal_items=(item,)), storage, signer))

    assert files["personal/i1/1.jpg"] == b"photo-1"
    assert files["personal/i1/2.jpg"] == b"photo-2"
    assert json.loads(files["personal.json"]) == [
        {"id": "i1", "name": "мої ключі", "classKey": "keys", "photos": ["personal/i1/1.jpg", "personal/i1/2.jpg"]}
    ]
    manifest = json.loads(files["manifest.json"])
    assert manifest["personal"] == "personal.json"
    assert {"personal/i1/1.jpg", "personal.json"} <= {f["path"] for f in manifest["files"]}


def test_a_png_photo_keeps_its_extension(signer):
    from sensepath_packager.package import PersonalItem

    storage = MemoryStorage()
    storage.objects[("datasets", "d1/1.clean")] = b"\x89PNG\r\n\x1a\nphoto-1"
    storage.objects[("datasets", "d1/2.clean")] = b"\xff\xd8\xffphoto-2"
    item = PersonalItem("i1", "мої ключі", "keys", "datasets", ("d1/1.clean", "d1/2.clean"))

    files = entries(built(request(personal_items=(item,)), storage, signer))

    assert files["personal/i1/1.png"] == storage.objects[("datasets", "d1/1.clean")]
    assert json.loads(files["personal.json"])[0]["photos"] == ["personal/i1/1.png", "personal/i1/2.jpg"]


def test_a_lost_photo_does_not_cost_the_whole_package(signer):
    from sensepath_packager.package import PersonalItem

    storage = MemoryStorage()
    storage.objects[("datasets", "d1/2.clean.jpg")] = b"photo-2"
    keys = PersonalItem("i1", "мої ключі", "keys", "datasets", ("d1/1.clean.jpg", "d1/2.clean.jpg"))
    cup = PersonalItem("i2", "моя чашка", "keys", "datasets", ("d1/3.clean.jpg",))

    files = entries(built(request(personal_items=(keys, cup)), storage, signer))

    assert files["personal/i1/2.jpg"] == b"photo-2"
    assert "personal/i1/1.jpg" not in files
    assert [item["photos"] for item in json.loads(files["personal.json"])] == [["personal/i1/2.jpg"], []]


def test_names_of_the_classes_travel_with_the_model(signer):
    files = entries(built(request(class_names={"keys": "Ключі"}), MemoryStorage(), signer))

    assert json.loads(files["names.json"]) == {"keys": "Ключі"}
    assert "names.json" in {f["path"] for f in json.loads(files["manifest.json"])["files"]}


def test_without_personal_items_there_is_no_list(signer):
    files = entries(built(request(), MemoryStorage(), signer))

    assert "personal.json" not in files
    assert json.loads(files["manifest.json"])["personal"] is None


def test_a_personal_item_with_an_unsafe_id_is_refused(signer):
    from sensepath_packager.package import PersonalItem

    item = PersonalItem("../x", "мої ключі", "keys", "datasets", ())
    with pytest.raises(ValueError):
        built(request(personal_items=(item,)), MemoryStorage(), signer)
