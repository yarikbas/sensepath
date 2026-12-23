import hashlib
import json

import pytest
from helpers import MemoryStorage, request
from test_package import entries, signer  # noqa: F401 - a fixture

from sensepath_packager.builder import PackageBuilder
from sensepath_packager.package import PersonalItem
from sensepath_packager.specialists import OWN_THINGS, Specialist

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


def test_the_shipped_model_is_the_measured_one():
    """Its limits were measured for exactly this file (README.md, "The model for own things")."""
    with OWN_THINGS.path.open("rb") as model:
        digest = hashlib.file_digest(model, "sha256").hexdigest()
    assert digest == "cd5c6c68b95a3cf34c03defe4bcc2ccc7d37fef1d9192be3acd431e89f35d21c"
    assert 0 < OWN_THINGS.threshold < OWN_THINGS.sure_threshold < 1
