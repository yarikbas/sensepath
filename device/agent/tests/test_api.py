import json

import httpx
import pytest

from sensepath_agent.api import HttpServiceApi, RemotePackage, ServiceError, Showing, Shown
from sensepath_agent.store import Pairing


def api_with(handler, token: str | None = "t1") -> HttpServiceApi:
    return HttpServiceApi("http://service/api/devices", token, transport=httpx.MockTransport(handler))


def test_device_calls_send_the_device_token():
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.path.endswith("/device/package"):
            return httpx.Response(
                200,
                json={"package": {"id": "p1", "sha256": "ab", "sizeBytes": 10, "status": "Ready"}, "alreadyInstalled": False},
            )
        if request.url.path.endswith("/device/signing-keys"):
            return httpx.Response(200, json=[{"keyId": "k1", "pem": "PEM"}])
        if request.url.path.endswith("/device/packages/p1/file"):
            return httpx.Response(200, content=b"zip")
        if request.url.path.endswith("/device/packages/p1/report"):
            assert json.loads(request.content) == {"kind": "installed", "detail": None}
            return httpx.Response(204)
        return httpx.Response(404)

    api = api_with(handler)

    assert api.latest() == RemotePackage("p1", "ab", 10, False)
    assert api.signing_keys() == {"k1": "PEM"}
    assert api.download("p1") == b"zip"
    api.report("p1", "installed")
    assert all(r.headers["authorization"] == "Device t1" for r in seen)


def test_a_download_can_be_put_off():
    with pytest.raises(ServiceError, match="put off"):
        api_with(lambda r: httpx.Response(200, content=b"zip")).download("p1", lambda: True)


def test_a_refused_download_says_why():
    with pytest.raises(ServiceError, match="410 PackageGone") as refusal:
        api_with(lambda r: httpx.Response(410, json={"code": "PackageGone"})).download("p1")
    assert refusal.value.answered


@pytest.mark.parametrize("call", ["latest", "showing", "signing_keys", "show"])
@pytest.mark.parametrize("page", [b"<html>Sign in to the hotel network</html>", b"[1]", b"null"])
def test_another_page_instead_of_the_service_means_no_network(call, page):
    api = api_with(lambda r: httpx.Response(200, content=page))
    with pytest.raises(ServiceError) as error:
        getattr(api, call)(*(["SensePath"] if call == "show" else []))
    assert not error.value.answered


def test_no_package_yet():
    assert api_with(lambda r: httpx.Response(204)).latest() is None


def test_a_revoked_device_is_told_so():
    with pytest.raises(ServiceError, match="401"):
        api_with(lambda r: httpx.Response(401)).latest()


def test_shows_the_device_and_learns_who_took_it():
    state = {"state": "visible", "deviceId": None, "ownerId": None}
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/devices/device/visible"
        seen.append((request.method, request.headers.get("authorization")))
        if request.method == "POST":
            assert json.loads(request.content) == {"name": "SensePath"}
            return httpx.Response(201, json={"name": "SensePath 2", "token": "secret", "visibleUntil": "2026-12-25T12:03:00Z"})
        return httpx.Response(200, json=state)

    api = api_with(handler, token=None)
    assert api.show("SensePath") == Shown("SensePath 2", "secret")
    mine = api.with_token("secret")
    assert mine.showing() == Showing()
    state["state"] = "expired"
    assert mine.hide() == Showing(over=True)
    state.update(state="paired", deviceId="d", ownerId="o")
    assert mine.showing() == Showing(Pairing("d", "o", "secret"))
    assert seen == [("POST", None), ("GET", "Device secret"), ("DELETE", "Device secret"), ("GET", "Device secret")]
