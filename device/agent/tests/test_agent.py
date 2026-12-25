import json
from dataclasses import replace

import pytest
from helpers import OWNER, Key, package, sha256

from sensepath_agent.agent import Agent, Failed, Installed, NothingNew, NotPaired
from sensepath_agent.api import RemotePackage, ServiceError, Showing, Shown
from sensepath_agent.store import AgentStore, Pairing

KEY = Key()


class FakeApi:
    def __init__(self) -> None:
        self.latest_package: RemotePackage | None = None
        self.files: dict[str, bytes] = {}
        self.reports: list[tuple[str, str, str | None]] = []
        self.keys = {KEY.key_id: KEY.pem}
        self.token: str | None = None
        self.lost: set[str] = set()
        self.device_id = "dev1"
        #: What the service answers while the device is visible: an answer for each question, the last one for the rest.
        self.answers: list[Showing | Exception] = [Showing()]
        self.shown: list[tuple[str, str | None]] = []
        self.hidden = 0

    def pair(self, code: str, name: str) -> Pairing:
        assert code == "123456"
        return Pairing(self.device_id, OWNER, f"token-for-{name}")

    def show(self, name: str) -> Shown:
        if "show" in self.lost:
            raise ServiceError("no network")
        self.shown.append((name, self.token))
        return Shown(f"{name} 2", "secret")

    def showing(self) -> Showing:
        assert self.token == "secret"
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer

    def hide(self) -> Showing:
        self.hidden += 1
        return self.showing()

    def with_token(self, token: str) -> "FakeApi":
        self.token = token
        return self

    def signing_keys(self) -> dict[str, str]:
        if "keys" in self.lost:
            raise ServiceError("no network")
        return self.keys

    def latest(self) -> RemotePackage | None:
        return self.latest_package

    def download(self, package_id: str) -> bytes:
        return self.files[package_id]

    def report(self, package_id: str, kind: str, detail: str | None = None) -> None:
        if kind in self.lost:
            raise ServiceError("no network")
        self.reports.append((package_id, kind, detail))
        if kind == "installed" and self.latest_package and self.latest_package.package_id == package_id:
            self.latest_package = replace(self.latest_package, already_installed=True)  # as the service does


@pytest.fixture
def api():
    return FakeApi()


@pytest.fixture
def agent(tmp_path, api):
    a = Agent(AgentStore(tmp_path / "home"), api)
    a.pair("123456", "Окуляри")
    return a


def offer(api: FakeApi, package_id: str, data: bytes, already: bool = False, digest: str | None = None) -> None:
    api.files[package_id] = data
    api.latest_package = RemotePackage(package_id, digest or sha256(data), len(data), already)


def test_pairing_keeps_the_token_and_trusted_keys(tmp_path, api):
    store = AgentStore(tmp_path / "h")

    Agent(store, api).pair("123456", "Окуляри")

    assert store.pairing() == Pairing("dev1", OWNER, "token-for-Окуляри")
    assert store.trusted_keys() == {KEY.key_id: KEY.pem}


def test_sync_needs_pairing(tmp_path, api):
    assert isinstance(Agent(AgentStore(tmp_path / "h"), api).sync(), NotPaired)


def test_nothing_to_do_without_a_package(agent):
    assert isinstance(agent.sync(), NothingNew)


def test_downloads_verifies_installs_and_reports(agent, api):
    offer(api, "p1", package(KEY, "p1"))

    result = agent.sync()

    assert result == Installed("p1")
    assert agent.store.current().package_id == "p1"
    assert api.reports == [("p1", "downloaded", None), ("p1", "installed", None)]
    assert api.token == "token-for-Окуляри"


def test_does_not_download_what_is_already_installed(agent, api):
    offer(api, "p1", package(KEY, "p1"))
    agent.sync()
    api.reports.clear()

    assert isinstance(agent.sync(), NothingNew)
    assert api.reports == []


def test_a_damaged_download_is_reported_and_not_installed(agent, api):
    offer(api, "p1", package(KEY, "p1"), digest="00" * 32)

    result = agent.sync()

    assert isinstance(result, Failed)
    assert "checksum" in result.reason
    assert agent.store.current() is None
    assert api.reports[-1][:2] == ("p1", "failed")


def test_a_package_with_a_bad_signature_is_reported(agent, api):
    offer(api, "p1", package(Key(), "p1"))

    result = agent.sync()

    assert isinstance(result, Failed)
    assert api.reports[-1][0:2] == ("p1", "failed")
    assert "unknown key" in api.reports[-1][2]


def test_the_server_cannot_add_a_key_later(agent, api):
    new_key = Key()
    api.keys = {KEY.key_id: KEY.pem, new_key.key_id: new_key.pem}
    offer(api, "p2", package(new_key, "p2"))

    result = agent.sync()

    assert isinstance(result, Failed)
    assert "pair the device again" in result.reason
    assert list(agent.store.trusted_keys()) == [KEY.key_id]


def test_pairing_again_takes_the_new_key_and_the_package(agent, api):
    new_key = Key()
    api.keys = {new_key.key_id: new_key.pem}
    offer(api, "p2", package(new_key, "p2"))
    agent.sync()

    agent.pair("123456", "Окуляри")

    assert agent.sync() == Installed("p2")
    assert list(agent.store.trusted_keys()) == [new_key.key_id]


def test_keys_missed_while_pairing_come_with_the_next_check(tmp_path, api):
    agent = Agent(AgentStore(tmp_path / "h"), api)
    old = Key()
    agent.store.save_keys({old.key_id: old.pem})  # from an earlier pairing
    api.lost = {"keys"}
    agent.pair("123456", "Окуляри")
    assert agent.store.trusted_keys() == {}

    api.lost = set()
    offer(api, "p1", package(KEY, "p1"))
    assert agent.sync() == Installed("p1")


def test_a_refused_package_is_not_downloaded_again_and_again(agent, api):
    offer(api, "p1", package(KEY, "p1", owner="o2"))
    assert isinstance(agent.sync(), Failed)
    api.reports.clear()

    assert isinstance(agent.sync(), NothingNew)
    assert api.reports == []


def test_a_damaged_download_is_tried_again(agent, api):
    data = package(KEY, "p1")
    offer(api, "p1", data)
    api.files["p1"] = data[:-10]
    assert isinstance(agent.sync(), Failed)

    api.files["p1"] = data
    assert agent.sync() == Installed("p1")


def test_imports_a_package_from_a_usb_stick(agent, tmp_path):
    usb = tmp_path / "usb" / "sensepath-hroshi-v3.zip"
    usb.parent.mkdir()
    usb.write_bytes(package(KEY, "p9"))

    assert agent.import_file(usb) == Installed("p9")
    assert agent.store.current().package_id == "p9"


def test_an_import_with_a_bad_signature_is_refused(agent, tmp_path):
    usb = tmp_path / "bad.zip"
    usb.write_bytes(package(Key(), "p9"))

    result = agent.import_file(usb)

    assert isinstance(result, Failed)
    assert agent.store.current() is None


def test_repeats_the_installed_report_until_the_service_gets_it(agent, api):
    offer(api, "p1", package(KEY, "p1"))
    api.lost = {"downloaded", "installed"}
    assert agent.sync() == Installed("p1")  # the package works even when nobody heard about it
    assert api.reports == []

    api.lost = set()
    assert isinstance(agent.sync(), NothingNew)
    assert api.reports == [("p1", "installed", None)]
    agent.sync()
    assert len(api.reports) == 1


def test_a_damaged_pairing_file_asks_to_pair_again(agent):
    (agent.store.root / "device.json").write_text("", encoding="utf-8")

    assert isinstance(agent.sync(), NotPaired)


def test_a_damaged_state_file_leads_to_a_new_install(agent, api):
    offer(api, "p1", package(KEY, "p1"))
    agent.sync()
    for name in ("current.json", "history.json"):
        (agent.store.root / name).write_text("{ half a fi", encoding="utf-8")

    assert agent.sync() == Installed("p1")
    assert agent.store.current().package_id == "p1"


def runtime_says(agent, **note: str) -> None:
    (agent.store.root / "running.json").write_text(json.dumps(note), encoding="utf-8")


def test_tells_the_website_that_a_package_did_not_start(agent, api):
    offer(api, "p1", package(KEY, "p1"))
    agent.sync()
    offer(api, "p2", package(KEY, "p2"))
    agent.sync()
    api.reports.clear()
    runtime_says(agent, packageId="p1", refused="p2")

    assert isinstance(agent.sync(), NothingNew)

    assert [r[:2] for r in api.reports] == [("p2", "failed"), ("p1", "installed")]
    assert "did not start" in api.reports[0][2]

    # The service knows it now; also after a restart of the agent there is nothing more to say.
    api.latest_package = replace(api.latest_package, already_installed=False)
    api.reports.clear()
    assert isinstance(agent.sync(), NothingNew)
    again = Agent(agent.store, api)
    assert isinstance(again.sync(), NothingNew)
    assert api.reports == []


def test_tells_it_again_after_pairing_anew(agent, api):
    offer(api, "p1", package(KEY, "p1"))
    agent.sync()
    offer(api, "p2", package(KEY, "p2"))
    agent.sync()
    runtime_says(agent, packageId="p1", refused="p2")
    agent.sync()
    api.reports.clear()
    # The website makes a new record of the device, which knows nothing of what the old one told.
    api.device_id = "dev2"
    api.latest_package = replace(api.latest_package, already_installed=False)
    agent.pair("123456", "Glasses")

    agent.sync()

    assert [r[:2] for r in api.reports] == [("p2", "failed"), ("p1", "installed")]


def test_says_it_later_when_the_connection_was_lost(agent, api):
    offer(api, "p1", package(KEY, "p1"))
    agent.sync()
    runtime_says(agent, packageId="p0", refused="p1")
    api.lost = {"failed"}
    agent.sync()
    api.lost = set()
    api.reports.clear()

    agent.sync()

    assert [r[:2] for r in api.reports] == [("p1", "failed"), ("p0", "installed")]


def test_a_package_that_starts_after_all_is_reported_as_installed(agent, api):
    offer(api, "p1", package(KEY, "p1"))
    agent.sync()
    runtime_says(agent, packageId="p0", refused="p1")
    agent.sync()
    api.latest_package = replace(api.latest_package, already_installed=False)
    api.reports.clear()
    runtime_says(agent, packageId="p1")

    agent.sync()

    assert api.reports == [("p1", "installed", None)]

    # And once more the other way round: the website must not go on believing the first news.
    runtime_says(agent, packageId="p0", refused="p1")
    agent.sync()
    assert [r[:2] for r in api.reports[1:]] == [("p1", "failed"), ("p0", "installed")]


TAKEN = Showing(Pairing("dev2", OWNER, "secret"))


def test_becomes_visible_and_belongs_to_the_one_who_takes_it(tmp_path, api):
    store = AgentStore(tmp_path / "h")
    api.answers = [Showing(), ServiceError("no network"), TAKEN]
    names, waits = [], []

    assert Agent(store, api).connect("SensePath", names.append, waits.append) is True

    assert names == ["SensePath 2"]
    assert api.shown == [("SensePath", None)]
    assert len(waits) == 3
    assert store.pairing() == Pairing("dev2", OWNER, "secret")
    assert store.trusted_keys() == {KEY.key_id: KEY.pem}


def test_a_paired_device_stays_with_its_owner_until_somebody_takes_it(agent, api):
    before = agent.store.pairing()
    api.answers = [Showing(over=True)]

    assert agent.connect("SensePath", lambda _: None, lambda _: False) is False

    assert api.shown == [("SensePath", before.token)]
    assert agent.store.pairing() == before


def test_a_device_taken_at_the_moment_it_hides_is_taken(agent, api):
    api.answers = [TAKEN]
    assert agent.connect("SensePath", lambda _: None, lambda _: True) is True
    assert api.hidden == 1


def test_hides_when_the_program_is_stopped(agent, api):
    def stopped(_seconds):
        raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        agent.connect("SensePath", lambda _: None, stopped)
    assert api.hidden == 1


def test_gives_up_when_the_network_is_gone_for_good(agent, api, monkeypatch):
    clock = iter(range(0, 10_000, 50))
    monkeypatch.setattr("sensepath_agent.agent.time.monotonic", lambda: next(clock))
    api.answers = [ServiceError("no network")]
    assert agent.connect("SensePath", lambda _: None, lambda _: False) is False
