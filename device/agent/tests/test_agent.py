from dataclasses import replace

import pytest
from helpers import Key, package, sha256

from sensepath_agent.agent import Agent, Failed, Installed, NothingNew, NotPaired
from sensepath_agent.api import RemotePackage, ServiceError
from sensepath_agent.store import AgentStore

KEY = Key()


class FakeApi:
    def __init__(self) -> None:
        self.latest_package: RemotePackage | None = None
        self.files: dict[str, bytes] = {}
        self.reports: list[tuple[str, str, str | None]] = []
        self.keys = {KEY.key_id: KEY.pem}
        self.token: str | None = None
        self.lost: set[str] = set()

    def pair(self, code: str, name: str) -> tuple[str, str]:
        assert code == "123456"
        return "dev1", f"token-for-{name}"

    def with_token(self, token: str) -> "FakeApi":
        self.token = token
        return self

    def signing_keys(self) -> dict[str, str]:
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

    assert store.pairing() == ("dev1", "token-for-Окуляри")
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


def test_a_rotated_key_is_picked_up_before_the_package(agent, api):
    new_key = Key()
    api.keys = {KEY.key_id: KEY.pem, new_key.key_id: new_key.pem}
    offer(api, "p2", package(new_key, "p2"))

    assert agent.sync() == Installed("p2")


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
