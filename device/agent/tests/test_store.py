import json
import os
import stat

import pytest
from helpers import Key, package

from sensepath_agent.package import InvalidPackageError
from sensepath_agent.store import AgentStore

KEY = Key()


@pytest.fixture
def store(tmp_path):
    s = AgentStore(tmp_path / "home")
    s.save_keys({KEY.key_id: KEY.pem})
    return s


def test_starts_unpaired_and_empty(tmp_path):
    s = AgentStore(tmp_path / "fresh")

    assert s.pairing() is None
    assert s.current() is None
    assert s.trusted_keys() == {}


def test_keeps_the_pairing_with_a_private_token_file(store):
    store.save_pairing("dev1", "secret-token")

    assert store.pairing() == ("dev1", "secret-token")
    if os.name == "posix":
        assert stat.S_IMODE((store.root / "token").stat().st_mode) == 0o600


def test_installs_a_verified_package_and_makes_it_current(store):
    installed = store.install(package(KEY, "p1"))

    assert installed.package_id == "p1"
    assert store.current().package_id == "p1"
    folder = store.package_dir("p1")
    assert (folder / "model" / "detector.onnx").read_bytes() == b"onnx-bytes"
    assert json.loads((folder / "config.json").read_text())["volume"] == 80


def test_a_bad_package_leaves_the_current_one_running(store):
    store.install(package(KEY, "p1"))

    with pytest.raises(InvalidPackageError):
        store.install(package(KEY, "p2", tamper={"config.json": b"{}"}))

    assert store.current().package_id == "p1"
    assert not store.package_dir("p2").exists()


def test_keeps_only_the_current_and_the_previous_package(store):
    for pid in ("p1", "p2", "p3"):
        store.install(package(KEY, pid))

    assert store.current().package_id == "p3"
    assert store.package_dir("p2").exists()
    assert not store.package_dir("p1").exists()


def test_installing_the_same_package_again_is_harmless(store):
    store.install(package(KEY, "p1"))
    store.install(package(KEY, "p1"))

    assert store.current().package_id == "p1"


def test_new_keys_replace_old_ones(store):
    other = Key()
    store.save_keys({other.key_id: other.pem})

    assert list(store.trusted_keys()) == [other.key_id]
