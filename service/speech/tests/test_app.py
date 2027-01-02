import threading
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from starlette.testclient import TestClient

from sensepath_speech.app import MOST_LETTERS, create_app
from sensepath_speech.auth import Tokens
from sensepath_speech.voice import NothingToSay

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
STRANGER = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class FakeSpeaker:
    def __init__(self) -> None:
        self.said: list[str] = []
        self.gate = threading.Event()
        self.gate.set()

    def say(self, text: str) -> bytes:
        self.gate.wait(5)
        if text == "…":
            raise NothingToSay
        self.said.append(text)
        return b"mp3:" + text.encode()


def token(key: Any = KEY, **claims: Any) -> dict[str, str]:
    whole = {
        "sub": "somebody",
        "iss": "sensepath-identity",
        "aud": "sensepath",
        "exp": time.time() + 60,
        **claims,
    }
    return {"Authorization": f"Bearer {jwt.encode(whole, key, 'RS256', {'kid': 'k'})}"}


@pytest.fixture
def speaker() -> FakeSpeaker:
    return FakeSpeaker()


@pytest.fixture
def client(speaker: FakeSpeaker) -> Iterator[TestClient]:
    tokens = Tokens(lambda _: KEY.public_key(), "sensepath-identity", "sensepath")
    with TestClient(create_app(lambda: speaker, tokens, waiting=1)) as client:
        deadline = time.time() + 5
        while client.get("/health/ready").status_code != 200:
            assert time.time() < deadline
        yield client


def test_a_signed_in_person_gets_the_sound_of_a_name(client: TestClient) -> None:
    answer = client.post("/say", json={"text": " Ключі від дачі "}, headers=token())

    assert answer.status_code == 200
    assert answer.headers["content-type"] == "audio/mpeg"
    assert answer.headers["cache-control"] == "no-store"
    assert answer.content == "mp3:Ключі від дачі".encode()


def test_the_same_words_are_made_once(client: TestClient, speaker: FakeSpeaker) -> None:
    for _ in range(3):
        client.post("/say", json={"text": "Чашка"}, headers=token())
    assert speaker.said == ["Чашка"]


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Bearer nonsense"},
        token(STRANGER),
        token(exp=time.time() - 3600),
        token(aud="other"),
        token(iss="other"),
    ],
)
def test_nobody_else_gets_anything(client: TestClient, speaker: FakeSpeaker, headers: dict[str, str]) -> None:
    assert client.post("/say", json={"text": "Чашка"}, headers=headers).status_code == 401
    assert speaker.said == []


@pytest.mark.parametrize("body", [b"", b"{", b"[]", b"{}", b'{"text": 1}', b'{"text": " "}', '{"text": "…"}'.encode()])
def test_nothing_to_say_is_a_bad_request(client: TestClient, body: bytes) -> None:
    assert client.post("/say", content=body, headers=token()).status_code == 400


def test_a_text_that_is_too_long_is_refused(client: TestClient, speaker: FakeSpeaker) -> None:
    assert client.post("/say", json={"text": "а" * (MOST_LETTERS + 1)}, headers=token()).status_code == 400
    assert client.post("/say", content=b"x" * 100_000, headers=token()).status_code == 400
    assert speaker.said == []


def test_whoever_would_wait_too_long_is_sent_away(client: TestClient, speaker: FakeSpeaker) -> None:
    speaker.gate.clear()
    with ThreadPoolExecutor(3) as pool:
        asked = [pool.submit(client.post, "/say", json={"text": text}, headers=token()) for text in ("а", "б", "в")]
        time.sleep(0.5)
        speaker.gate.set()
        codes = sorted(a.result().status_code for a in asked)
    assert codes == [200, 200, 429]
    assert client.post("/say", json={"text": "г"}, headers=token()).status_code == 200


def test_words_of_people_are_not_written_down(client: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level("DEBUG"):
        client.post("/say", json={"text": "Таємниця"}, headers=token())
    assert "Таємниця" not in caplog.text


def test_it_is_alive_before_the_voice_is_loaded(speaker: FakeSpeaker) -> None:
    loaded = threading.Event()

    def load() -> FakeSpeaker:
        loaded.wait(5)
        return speaker

    with TestClient(create_app(load, Tokens(lambda _: KEY.public_key(), "sensepath-identity", "sensepath"))) as client:
        assert client.get("/health/live").status_code == 200
        assert client.get("/health/ready").status_code == 503
        assert client.post("/say", json={"text": "Чашка"}, headers=token()).status_code == 503
        loaded.set()


def test_the_voice_is_loaded_again_when_it_could_not_be(speaker: FakeSpeaker) -> None:
    tries = []

    def load() -> FakeSpeaker:
        tries.append(1)
        if len(tries) < 3:
            raise OSError("the disk is not there yet")
        return speaker

    tokens = Tokens(lambda _: KEY.public_key(), "sensepath-identity", "sensepath")
    with TestClient(create_app(load, tokens, again=0.01)) as client:
        deadline = time.time() + 5
        while client.get("/health/ready").status_code != 200:
            assert time.time() < deadline
        assert client.post("/say", json={"text": "Чашка"}, headers=token()).status_code == 200
    assert len(tries) == 3
