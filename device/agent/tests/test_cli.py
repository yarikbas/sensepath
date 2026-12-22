from types import SimpleNamespace

from helpers import Key, package, sha256
from test_agent import FakeApi

from sensepath_agent import cli
from sensepath_agent.api import RemotePackage
from sensepath_agent.cli import main

KEY = Key()


def run(tmp_path, api, *args):
    return main(["--home", str(tmp_path / "home"), *args], api_factory=lambda url: api)


def test_pair_sync_status(tmp_path, capsys):
    api = FakeApi()
    api.keys = {KEY.key_id: KEY.pem}
    data = package(KEY, "p1")
    api.files["p1"] = data
    api.latest_package = RemotePackage("p1", sha256(data), len(data), False)

    assert run(tmp_path, api, "pair", "123 456", "--name", "Окуляри") == 0
    assert run(tmp_path, api, "sync") == 0
    assert run(tmp_path, api, "status") == 0

    out = capsys.readouterr().out
    assert "Paired as device dev1" in out
    assert "Installed package p1" in out
    assert "Current package: p1" in out


def test_sync_before_pairing_says_what_to_do(tmp_path, capsys):
    assert run(tmp_path, FakeApi(), "sync") == 2
    assert "pair" in capsys.readouterr().out


def test_import_refuses_an_unsigned_zip(tmp_path, capsys):
    api = FakeApi()
    run(tmp_path, api, "pair", "123456")
    bad = tmp_path / "bad.zip"
    bad.write_bytes(package(Key(), "p2"))

    assert run(tmp_path, api, "import", str(bad)) == 1
    assert "refused" in capsys.readouterr().out


def test_going_back_to_an_older_package_takes_a_flag(tmp_path, capsys):
    api = FakeApi()
    api.keys = {KEY.key_id: KEY.pem}
    run(tmp_path, api, "pair", "123456")
    new, old = tmp_path / "new.zip", tmp_path / "old.zip"
    new.write_bytes(package(KEY, "new", created_at="2026-12-20T10:00:00Z"))
    old.write_bytes(package(KEY, "old", created_at="2026-12-10T10:00:00Z"))
    run(tmp_path, api, "import", str(new))

    assert run(tmp_path, api, "import", str(old)) == 1
    assert "--older" in capsys.readouterr().out

    assert run(tmp_path, api, "import", str(old), "--older") == 0


def test_watching_survives_any_error(tmp_path, monkeypatch):
    api = FakeApi()
    run(tmp_path, api, "pair", "123456")
    checks = []

    def latest():
        checks.append(len(checks))
        if len(checks) == 1:
            raise OSError("No space left on device")
        if len(checks) == 2:
            raise KeyError("package")

    class Stop:
        def wait(self, _seconds):
            if len(checks) == 3:
                raise KeyboardInterrupt

        def is_set(self):
            return False

    api.latest = latest
    monkeypatch.setattr(cli, "threading", SimpleNamespace(Event=Stop))

    assert run(tmp_path, api, "watch") == 0
    assert len(checks) == 3
