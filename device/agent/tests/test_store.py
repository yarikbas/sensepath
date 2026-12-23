import json
import os
import stat
from pathlib import Path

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


def test_installing_a_damaged_package_again_repairs_it(store):
    store.install(package(KEY, "p1"))
    folder = store.package_dir("p1")
    # What a power cut can leave: a name without the bytes, and a file that is gone.
    (folder / "model" / "detector.onnx").write_bytes(b"")
    (folder / "labels.json").unlink()

    store.install(package(KEY, "p1"))

    assert (folder / "model" / "detector.onnx").read_bytes() == b"onnx-bytes"
    assert (folder / "labels.json").exists()


def test_a_failed_repair_leaves_the_copy_that_was_there(store, monkeypatch):
    store.install(package(KEY, "p1"))
    folder = store.package_dir("p1")
    (folder / "labels.json").unlink()
    replace = os.replace

    def refuse_the_new_one(old, new):
        if Path(new) == folder and (Path(old) / "labels.json").exists():
            raise OSError("the disk is gone")
        replace(old, new)

    monkeypatch.setattr(os, "replace", refuse_the_new_one)
    with pytest.raises(OSError):
        store.install(package(KEY, "p1"))

    assert (folder / "model" / "detector.onnx").read_bytes() == b"onnx-bytes"


def test_a_package_whose_folder_is_gone_is_not_installed(store):
    store.install(package(KEY, "p1"))
    store.package_dir("p1").rename(store.root / "elsewhere")

    assert store.current() is None


@pytest.mark.skipif(os.name != "posix", reason="only there a folder can be flushed")
def test_everything_is_on_the_disk_before_the_next_step(store, monkeypatch):
    steps = []
    fsync, replace = os.fsync, os.replace

    def saved(fd):
        path = Path(os.readlink(f"/proc/self/fd/{fd}"))
        steps.append("packages/new" if path.name.startswith(".incoming-") else path.name)
        fsync(fd)

    def renamed(old, new):
        steps.append(f"-> {Path(new).name}")
        replace(old, new)

    monkeypatch.setattr(os, "fsync", saved)
    monkeypatch.setattr(os, "replace", renamed)

    store.install(package(KEY, "p1"))

    published = steps.index("-> p1")
    assert {"detector.onnx", "detector.blob", "labels.json", "config.json", "model"} <= set(steps[:published])
    assert steps[published - 1] == "packages/new"
    assert steps[published : published + 5] == [
        "-> p1",
        "packages",
        ".current.json.tmp",
        "-> current.json",
        store.root.name,
    ]


def test_what_an_interrupted_installation_left_is_removed_later(store):
    left, fresh = (store.root / "packages" / name for name in (".incoming-left", ".incoming-now"))
    for folder in (left, fresh):
        folder.mkdir()
        (folder / "detector.onnx").write_bytes(b"half")
    os.utime(left, (0, 0))

    store.install(package(KEY, "p1"))

    assert not left.exists()
    assert fresh.exists()  # perhaps another agent is unpacking into it right now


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
