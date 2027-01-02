import json
import time
from types import SimpleNamespace

import pytest
from helpers import OWNER, Key, package, sha256
from test_agent import FakeApi

from sensepath_agent import cli
from sensepath_agent.api import RemotePackage, ServiceError, Showing
from sensepath_agent.cli import main
from sensepath_agent.store import AgentStore, Pairing

KEY = Key()


def run(tmp_path, api, *args):
    return main(["--home", str(tmp_path / "home"), *args], api_factory=lambda url: api)


def paired(tmp_path, api):
    store = AgentStore(tmp_path / "home")
    store.save_pairing("dev1", OWNER, "secret")
    store.save_keys(api.keys)


def test_sync_and_status(tmp_path, capsys):
    api = FakeApi()
    api.keys = {KEY.key_id: KEY.pem}
    data = package(KEY, "p1")
    api.files["p1"] = data
    api.latest_package = RemotePackage("p1", sha256(data), len(data), False)

    paired(tmp_path, api)
    assert run(tmp_path, api, "sync") == 0
    assert run(tmp_path, api, "status") == 0

    out = capsys.readouterr().out
    assert "Device: dev1" in out
    assert "Installed package p1" in out
    assert "Current package: p1" in out


def test_sync_before_pairing_says_what_to_do(tmp_path, capsys):
    assert run(tmp_path, FakeApi(), "sync") == 2
    assert "sensepath-agent connect" in capsys.readouterr().out


def test_import_refuses_an_unsigned_zip(tmp_path, capsys):
    api = FakeApi()
    paired(tmp_path, api)
    bad = tmp_path / "bad.zip"
    bad.write_bytes(package(Key(), "p2"))

    assert run(tmp_path, api, "import", str(bad)) == 1
    assert "refused" in capsys.readouterr().out


def test_going_back_to_an_older_package_takes_a_flag(tmp_path, capsys):
    api = FakeApi()
    api.keys = {KEY.key_id: KEY.pem}
    paired(tmp_path, api)
    new, old = tmp_path / "new.zip", tmp_path / "old.zip"
    new.write_bytes(package(KEY, "new", created_at="2026-12-20T10:00:00Z"))
    old.write_bytes(package(KEY, "old", created_at="2026-12-10T10:00:00Z"))
    run(tmp_path, api, "import", str(new))

    assert run(tmp_path, api, "import", str(old)) == 1
    assert "--older" in capsys.readouterr().out

    assert run(tmp_path, api, "import", str(old), "--older") == 0


def test_watching_survives_any_error(tmp_path, monkeypatch):
    api = FakeApi()
    paired(tmp_path, api)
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


TAKEN = Showing(Pairing("dev2", OWNER, "secret"))


class Stop:
    """Time that passes at once; the program is stopped after so many waits."""

    def __init__(self, waits: int = 10, meanwhile=lambda: None) -> None:
        self.left = waits
        self.meanwhile = meanwhile

    def wait(self, _seconds):
        self.meanwhile()
        self.left -= 1
        if self.left < 0:
            raise KeyboardInterrupt

    def is_set(self):
        return False


def stop_after(monkeypatch, **kwargs):
    monkeypatch.setattr(cli, "threading", SimpleNamespace(Event=lambda: Stop(**kwargs)))


@pytest.mark.parametrize(("answer", "code", "said"), [(TAKEN, 0, "Paired"), (Showing(over=True), 2, "Nobody")])
def test_connect_says_the_name_on_the_website_and_how_it_ended(tmp_path, capsys, monkeypatch, answer, code, said):
    api = FakeApi()
    api.answers = [answer]
    stop_after(monkeypatch)

    assert run(tmp_path, api, "connect") == code

    out = capsys.readouterr().out
    assert "shows this device as SensePath 2" in out
    assert said in out


def press(home, request_id="r1", at=None):
    (home / "connect-request.json").write_text(json.dumps({"id": request_id, "at": time.time() if at is None else at}))


def answer(home):
    return json.loads((home / "connection.json").read_text(encoding="utf-8"))


def test_the_button_on_the_device_connects_it_and_the_package_comes_at_once(tmp_path, monkeypatch):
    home = tmp_path / "home"
    api = FakeApi()
    api.answers = [Showing(), TAKEN]
    data = package(KEY, "p1")
    api.keys = {KEY.key_id: KEY.pem}
    api.files["p1"] = data
    api.latest_package = RemotePackage("p1", sha256(data), len(data), False)
    AgentStore(home)
    answers = []

    def meanwhile():
        if not answers:
            press(home)
        answers.append(answer(home) if (home / "connection.json").exists() else None)

    stop_after(monkeypatch, meanwhile=meanwhile, waits=4)

    assert run(tmp_path, api, "watch") == 0

    assert {"id": "r1", "state": "visible", "name": "SensePath 2"} in answers
    assert answer(home) == {"id": "r1", "state": "paired", "name": ""}
    assert AgentStore(home).current().package_id == "p1"


def test_the_button_pressed_again_starts_anew(tmp_path, monkeypatch):
    home = tmp_path / "home"
    api = FakeApi()
    AgentStore(home)
    presses = iter([lambda: press(home, "r1"), lambda: press(home, "r2")])
    stop_after(monkeypatch, meanwhile=lambda: next(presses, lambda: None)(), waits=4)

    run(tmp_path, api, "watch")

    assert len(api.shown) == 2
    assert answer(home)["id"] == "r2"


def test_the_person_hears_that_there_is_no_network(tmp_path, monkeypatch):
    home = tmp_path / "home"
    api = FakeApi()
    api.lost.add("show")
    AgentStore(home)
    press(home)
    stop_after(monkeypatch, waits=1)

    run(tmp_path, api, "watch")

    assert answer(home)["state"] == "offline"


def test_a_refusal_of_the_website_is_not_called_a_missing_network(tmp_path, monkeypatch):
    home = tmp_path / "home"
    api = FakeApi()

    def too_often(_name):
        raise ServiceError("POST /device/visible -> 429", answered=True)

    api.show = too_often
    AgentStore(home)
    press(home)
    stop_after(monkeypatch, waits=1)

    run(tmp_path, api, "watch")

    assert answer(home)["state"] == "refused"


def test_the_button_does_not_wait_for_the_end_of_a_download(tmp_path, monkeypatch):
    home = tmp_path / "home"
    api = FakeApi()
    paired(tmp_path, api)
    data = package(KEY, "p1")
    api.files["p1"] = data
    api.latest_package = RemotePackage("p1", sha256(data), len(data), False)
    api.keys = {KEY.key_id: KEY.pem}
    slow = api.download

    def download(package_id, give_up):
        if api.downloads == 0:
            press(home)
        return slow(package_id, give_up)

    api.download = download
    api.answers = [TAKEN]
    stop_after(monkeypatch, waits=3)

    run(tmp_path, api, "watch")

    assert answer(home)["state"] == "paired"
    assert AgentStore(home).current().package_id == "p1"


@pytest.mark.parametrize("damage", [lambda home: press(home, at=0), lambda home: (home / "connect-request.json").write_text("{")])
def test_an_old_or_damaged_request_makes_nothing_visible(tmp_path, monkeypatch, damage):
    home = tmp_path / "home"
    api = FakeApi()
    AgentStore(home)
    damage(home)
    stop_after(monkeypatch, waits=1)

    run(tmp_path, api, "watch")

    assert api.shown == []
    assert not (home / "connect-request.json").exists()
