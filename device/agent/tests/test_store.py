import json
import os
import stat

import pytest
from helpers import OWNER, Key, package

from sensepath_agent.package import InvalidPackageError, OlderPackageError
from sensepath_agent.store import AgentStore, Pairing

KEY = Key()


@pytest.fixture
def store(tmp_path):
    s = AgentStore(tmp_path / "home")
    s.save_pairing("dev1", OWNER, "secret-token")
    s.save_keys({KEY.key_id: KEY.pem})
    return s


def test_starts_unpaired_and_empty(tmp_path):
    s = AgentStore(tmp_path / "fresh")

    assert s.pairing() is None
    assert s.current() is None
    assert s.trusted_keys() == {}


def test_keeps_the_pairing_with_a_private_token_file(store):
    assert store.pairing() == Pairing("dev1", OWNER, "secret-token")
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


def test_the_package_in_use_stays_until_the_runtime_takes_another(store):
    store.install(package(KEY, "p1"))
    running = store.root / "running.json"
    running.write_text('{"packageId": "p1"}', encoding="utf-8")
    for pid in ("p2", "p3"):
        store.install(package(KEY, pid))
    assert store.package_dir("p1").exists()

    running.write_text('{"packageId": "p3"}', encoding="utf-8")
    store.install(package(KEY, "p4"))

    assert not store.package_dir("p1").exists()
    assert not store.package_dir("p2").exists()


def test_new_keys_replace_old_ones(store):
    other = Key()
    store.save_keys({other.key_id: other.pem})

    assert list(store.trusted_keys()) == [other.key_id]


def test_someone_elses_package_is_refused(store):
    with pytest.raises(InvalidPackageError, match="another account"):
        store.install(package(KEY, "p1", owner="o2"))

    assert store.current() is None


def test_an_older_package_needs_a_yes(store):
    store.install(package(KEY, "new", created_at="2026-12-20T10:00:00Z"))
    old = package(KEY, "old", created_at="2026-12-10T10:00:00Z")

    with pytest.raises(OlderPackageError, match="2026-12-10"):
        store.install(old)
    assert store.current().package_id == "new"

    store.install(old, allow_older=True)
    assert store.current().package_id == "old"


def test_a_new_owner_does_not_wait_for_a_package_newer_than_the_old_owners(store):
    store.install(package(KEY, "p1", created_at="2026-12-20T10:00:00Z"))
    store.save_pairing("dev1", "o2", "token")

    store.install(package(KEY, "p2", owner="o2", created_at="2026-12-10T10:00:00Z"))

    assert store.current().package_id == "p2"


def test_a_pairing_that_does_not_know_the_owner_is_made_again(store):
    (store.root / "device.json").write_text('{"deviceId": "dev1"}', encoding="utf-8")

    assert store.pairing() is None
