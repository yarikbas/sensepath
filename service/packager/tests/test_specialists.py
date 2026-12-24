import hashlib
import json
from collections import Counter
from dataclasses import replace

import pytest
from helpers import MemoryStorage, request
from test_package import entries, signer  # noqa: F401 - a fixture

from sensepath_packager.builder import PackageBuilder
from sensepath_packager.package import PersonalItem
from sensepath_packager.specialists import OWN_THINGS, Specialist, Strangers

ITEM = PersonalItem("i1", "мої ключі", "keys", "datasets", ("d1/1.clean.jpg",))


@pytest.fixture
def specialist(tmp_path) -> Specialist:
    (tmp_path / "own-things.onnx").write_bytes(b"a small network")
    return Specialist("own-things", tmp_path / "own-things.onnx", input_size=224, threshold=0.68, sure_threshold=0.76)


def packed(signer, specialist, **changes) -> dict[str, bytes]:  # noqa: F811
    storage = MemoryStorage()
    storage.objects[("datasets", "d1/1.clean.jpg")] = b"photo-1"
    result = PackageBuilder(storage, signer, "device-packages", specialist).build(request(**changes))
    return entries(storage.objects[("device-packages", result.key)])


def test_own_things_bring_the_model_that_knows_them(signer, specialist):  # noqa: F811
    files = packed(signer, specialist, personal_items=(ITEM,))

    manifest = json.loads(files["manifest.json"])
    assert files["specialists/own-things.onnx"] == b"a small network"
    assert manifest["specialists"] == [
        {
            "task": "own-things",
            "model": "specialists/own-things.onnx",
            "inputSize": 224,
            "threshold": 0.68,
            "sureThreshold": 0.76,
        }
    ]
    assert "specialists/own-things.onnx" in {f["path"] for f in manifest["files"]}


def test_a_package_without_own_things_stays_small(signer, specialist):  # noqa: F811
    files = packed(signer, specialist)

    assert "specialists/own-things.onnx" not in files
    assert json.loads(files["manifest.json"])["specialists"] == []


def with_head(signer, specialist, head: bytes, **changes) -> dict[str, bytes]:  # noqa: F811
    """A package whose detector has ``head`` in it, split over two of the pieces it is read in."""

    class Storage(MemoryStorage):
        def read(self, bucket, key):
            content = b"".join(super().read(bucket, key))
            middle = len(content) // 2
            yield content[:middle]
            yield content[middle:]

    storage = Storage()
    storage.objects[("datasets", "d1/1.clean.jpg")] = b"photo-1"
    storage.objects[(request().bucket, request().onnx_key)] = b"weights " + head + b" weights"
    result = PackageBuilder(storage, signer, "device-packages", specialist).build(request(**changes))
    return entries(storage.objects[("device-packages", result.key)])


def head_for(model: bytes) -> bytes:
    return f'{{"eyes": "{hashlib.sha256(model).hexdigest()}"}}'.encode()


def test_a_detector_with_a_head_for_the_model_brings_it_to_name_things(signer, specialist):  # noqa: F811
    files = with_head(signer, specialist, head_for(b"a small network"))

    assert files["specialists/own-things.onnx"] == b"a small network"
    assert json.loads(files["manifest.json"])["specialists"] == [
        {"task": "name", "model": "specialists/own-things.onnx", "inputSize": 224}
    ]


def test_naming_and_own_things_share_one_file(signer, specialist):  # noqa: F811
    files = with_head(signer, specialist, head_for(b"a small network"), personal_items=(ITEM,))

    manifest = json.loads(files["manifest.json"])
    assert [entry["task"] for entry in manifest["specialists"]] == ["name", "own-things"]
    assert [f["path"] for f in manifest["files"]].count("specialists/own-things.onnx") == 1


def test_a_head_made_for_another_model_is_left_alone(signer, specialist):  # noqa: F811
    files = with_head(signer, specialist, head_for(b"another network"))

    assert json.loads(files["manifest.json"])["specialists"] == []


def test_the_shipped_model_is_the_measured_one():
    """Its limits were measured for exactly this file (README.md, "The model for own things")."""
    with OWN_THINGS.path.open("rb") as model:
        digest = hashlib.file_digest(model, "sha256").hexdigest()
    assert digest == "cd5c6c68b95a3cf34c03defe4bcc2ccc7d37fef1d9192be3acd431e89f35d21c"
    assert 0 < OWN_THINGS.threshold < OWN_THINGS.sure_threshold < 1


@pytest.fixture
def with_strangers(tmp_path, specialist) -> Specialist:
    folder = tmp_path / "strangers"
    listed = []
    for kind in ("keys", "phone"):
        (folder / kind).mkdir(parents=True)
        (folder / kind / "1.jpg").write_bytes(f"another's {kind}".encode())
        listed.append({"classKey": kind, "photo": f"{kind}/1.jpg", "author": "Olena", "license": "CC BY 2.0"})
    (folder / "strangers.json").write_text(json.dumps(listed))
    return replace(specialist, strangers=Strangers(folder, threshold=0.4, sure_threshold=0.5))


def test_own_things_bring_other_things_of_their_kind(signer, with_strangers):  # noqa: F811
    files = packed(signer, with_strangers, personal_items=(ITEM,))

    manifest = json.loads(files["manifest.json"])
    assert manifest["specialists"][0]["strangers"] == {
        "list": "specialists/strangers/strangers.json",
        "threshold": 0.4,
        "sureThreshold": 0.5,
    }
    assert files["specialists/strangers/keys/1.jpg"] == b"another's keys"
    assert "specialists/strangers/phone/1.jpg" not in files
    assert json.loads(files["specialists/strangers/strangers.json"]) == [
        {"classKey": "keys", "photo": "keys/1.jpg", "author": "Olena", "license": "CC BY 2.0"}
    ]
    assert {"specialists/strangers/strangers.json", "specialists/strangers/keys/1.jpg"} <= {f["path"] for f in manifest["files"]}


def test_a_kind_nobody_has_pictures_of_is_told_without_strangers(signer, with_strangers):  # noqa: F811
    files = packed(signer, with_strangers, personal_items=(replace(ITEM, class_key="umbrella"),))

    assert "strangers" not in json.loads(files["manifest.json"])["specialists"][0]
    assert not [path for path in files if "strangers" in path]


def test_every_shipped_stranger_is_there_and_has_an_author():
    strangers = OWN_THINGS.strangers
    listed = json.loads((strangers.folder / "strangers.json").read_text(encoding="utf-8"))

    assert min(Counter(entry["classKey"] for entry in listed).values()) >= 10
    assert all(entry["author"] and entry["page"] and entry["license"] == "CC BY 2.0" for entry in listed)
    photos = {path.relative_to(strangers.folder).as_posix() for path in strangers.folder.rglob("*.jpg")}
    assert photos == {entry["photo"] for entry in listed}
    assert 0 < strangers.threshold < strangers.sure_threshold < 1
