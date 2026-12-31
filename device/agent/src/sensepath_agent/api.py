"""The service side, as the device sees it (gateway route ``/api/devices/device/...``)."""

from __future__ import annotations

import contextlib
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from typing import Protocol

import httpx

from .store import Pairing


@dataclass(frozen=True)
class RemotePackage:
    package_id: str
    sha256: str
    size_bytes: int
    already_installed: bool


@dataclass(frozen=True)
class Shown:
    """The website shows this device under ``name``; ``token`` is its secret, and later its device token."""

    name: str
    token: str


@dataclass(frozen=True)
class Showing:
    """``pairing``: somebody has taken the device. Without it: ``over`` once the website no longer shows it."""

    pairing: Pairing | None = None
    over: bool = False


class ServiceError(Exception):
    """The service refused or could not be reached. ``answered``: the network is all right, the service said no."""

    def __init__(self, message: str, answered: bool = False) -> None:
        super().__init__(message)
        self.answered = answered


def never() -> bool:
    return False


class ServiceApi(Protocol):
    def show(self, name: str) -> Shown: ...

    def showing(self) -> Showing: ...

    def hide(self) -> Showing: ...

    def with_token(self, token: str) -> ServiceApi: ...

    def signing_keys(self) -> dict[str, str]: ...

    def latest(self) -> RemotePackage | None: ...

    def download(self, package_id: str, give_up: Callable[[], bool] = never) -> bytes:
        """``give_up`` is asked between the pieces: something that cannot wait for the rest has come up."""
        ...

    def report(self, package_id: str, kind: str, detail: str | None = None) -> None: ...


class HttpServiceApi:
    def __init__(
        self, base_url: str, token: str | None = None, transport: httpx.BaseTransport | None = None, timeout: float = 30
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._token = token
        self._transport = transport
        self._timeout = timeout
        headers = {"Authorization": f"Device {token}"} if token else {}
        self._http = httpx.Client(base_url=self._base_url, headers=headers, transport=transport, timeout=timeout)

    def with_token(self, token: str) -> HttpServiceApi:
        return HttpServiceApi(self._base_url, token, self._transport, self._timeout)

    def show(self, name: str) -> Shown:
        """With the token of a paired device the service knows whose old record to end."""
        with _sense("/device/visible"):
            body = self._call("POST", "/device/visible", json={"name": name}).json()
            return Shown(body["name"], body["token"])

    def showing(self) -> Showing:
        return self._showing("GET")

    def hide(self) -> Showing:
        return self._showing("DELETE")

    def _showing(self, method: str) -> Showing:
        with _sense("/device/visible"):
            body = self._call(method, "/device/visible").json()
            if body["state"] == "paired" and self._token:
                return Showing(Pairing(body["deviceId"], body["ownerId"], self._token))
            return Showing(over=body["state"] != "visible")

    def signing_keys(self) -> dict[str, str]:
        with _sense("/device/signing-keys"):
            return {k["keyId"]: k["pem"] for k in self._call("GET", "/device/signing-keys").json()}

    def latest(self) -> RemotePackage | None:
        response = self._call("GET", "/device/package")
        if response.status_code == 204:
            return None
        with _sense("/device/package"):
            body = response.json()
            p = body["package"]
            return RemotePackage(p["id"], p.get("sha256") or "", int(p.get("sizeBytes") or 0), bool(body.get("alreadyInstalled")))

    def download(self, package_id: str, give_up: Callable[[], bool] = never) -> bytes:
        path = f"/device/packages/{package_id}/file"
        data = bytearray()
        try:
            with self._http.stream("GET", path) as response:
                if response.status_code >= 400:
                    response.read()
                _raise_refusal("GET", path, response)
                for piece in response.iter_bytes():
                    if give_up():
                        raise ServiceError(f"the download of package {package_id} was put off")
                    data += piece
        except httpx.HTTPError as error:
            raise ServiceError(f"service unreachable: {error}") from error
        return bytes(data)

    def report(self, package_id: str, kind: str, detail: str | None = None) -> None:
        self._call("POST", f"/device/packages/{package_id}/report", json={"kind": kind, "detail": detail})

    def _call(self, method: str, path: str, **kwargs) -> httpx.Response:
        try:
            response = self._http.request(method, path, **kwargs)
        except httpx.HTTPError as error:
            raise ServiceError(f"service unreachable: {error}") from error
        _raise_refusal(method, path, response)
        return response


def _raise_refusal(method: str, path: str, response: httpx.Response) -> None:
    if response.status_code < 400:
        return
    code = ""
    with contextlib.suppress(ValueError, AttributeError):
        code = response.json().get("code", "")
    raise ServiceError(f"{method} {path} -> {response.status_code} {code}".strip(), answered=True)


@contextlib.contextmanager
def _sense(path: str) -> Iterator[None]:
    """A page that asks to sign in to the network of a hotel answers instead of the service."""
    try:
        yield
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        raise ServiceError(f"{path}: this is not the service ({error!r})") from error
