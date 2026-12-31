"""HTTP: `POST /say` and the probes."""

import json
import logging
import threading
import time
from collections import OrderedDict
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Protocol

from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .auth import Tokens
from .voice import NothingToSay

log = logging.getLogger("sensepath_speech")

# About twenty seconds of speech; the site sends one sentence at a time.
MOST_LETTERS = 300
MOST_BYTES = 8_000
# A second of speech takes about 5 kB.
MOST_KEPT = 500
WAITING = 8
# Seconds before the voice is loaded again after a failure; twice as long every time, up to the second number.
AGAIN = 5.0
MOST_AGAIN = 300.0


class Speaker(Protocol):
    """Port: says a text; the sound is an MP3. Raises `NothingToSay`."""

    def say(self, text: str) -> bytes: ...


class Busy(Exception):
    """Whoever waits so long is better off without the sound."""


class NotReady(Exception):
    """The voice is still being loaded."""


class Studio:
    """One phrase at a time, because the voice takes the whole processor. What was said is kept, only in memory."""

    def __init__(self, load: Callable[[], Speaker], waiting: int, again: float = AGAIN) -> None:
        self._load = load
        self._again = again
        self._speaker: Speaker | None = None
        self._kept: OrderedDict[str, bytes] = OrderedDict()
        self._lock = threading.Lock()
        self._places = threading.BoundedSemaphore(waiting + 1)

    @property
    def ready(self) -> bool:
        return self._speaker is not None

    def open(self) -> None:
        def load() -> None:
            # Nobody restarts a service that is alive but not ready, so a passing trouble with the files must pass here too.
            pause = self._again
            while True:
                try:
                    self._speaker = self._load()
                except Exception:
                    log.exception("The voice could not be loaded, trying again in %.0f s", pause)
                    time.sleep(pause)
                    pause = min(pause * 2, MOST_AGAIN)
                else:
                    log.info("The voice is ready")
                    return

        threading.Thread(target=load, name="load-voice", daemon=True).start()

    def say(self, text: str) -> bytes:
        kept = self._kept.get(text)
        if kept is not None:
            return kept
        if self._speaker is None:
            raise NotReady
        if not self._places.acquire(blocking=False):
            raise Busy
        try:
            with self._lock:
                # Somebody before us may have asked for the same.
                sound = self._kept.get(text) or self._speaker.say(text)
                self._kept[text] = sound
                self._kept.move_to_end(text)
                if len(self._kept) > MOST_KEPT:
                    self._kept.popitem(last=False)
                return sound
        finally:
            self._places.release()


def create_app(load: Callable[[], Speaker], tokens: Tokens, waiting: int = WAITING, again: float = AGAIN) -> Starlette:
    studio = Studio(load, waiting, again)

    async def say(request: Request) -> Response:
        try:
            if not await run_in_threadpool(tokens.allow, request.headers.get("authorization")):
                return _problem(401, "Unauthorized")
        except ConnectionError:
            return _problem(503, "IdentityUnavailable")
        text = await _text(request)
        if text is None:
            return _problem(400, "InvalidText")
        try:
            sound = await run_in_threadpool(studio.say, text)
        except NothingToSay:
            return _problem(400, "InvalidText")
        except Busy:
            return _problem(429, "Busy")
        except NotReady:
            return _problem(503, "NotReady")
        # The words may be private, so nobody on the way keeps the sound; the site remembers it itself.
        return Response(sound, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})

    async def live(_: Request) -> Response:
        return Response()

    async def ready(_: Request) -> Response:
        return Response(status_code=200 if studio.ready else 503)

    @asynccontextmanager
    async def lifespan(_: Starlette) -> AsyncIterator[None]:
        studio.open()
        yield

    return Starlette(
        routes=[
            Route("/say", say, methods=["POST"]),
            Route("/health/live", live),
            Route("/health/ready", ready),
        ],
        lifespan=lifespan,
    )


def _problem(status: int, code: str) -> Response:
    return JSONResponse({"status": status, "code": code}, status, media_type="application/problem+json")


async def _text(request: Request) -> str | None:
    body = b""
    async for part in request.stream():
        body += part
        if len(body) > MOST_BYTES:
            return None
    try:
        text = json.loads(body)["text"]
    except (ValueError, KeyError, TypeError):
        return None
    text = text.strip() if isinstance(text, str) else ""
    return text if 0 < len(text) <= MOST_LETTERS else None
