"""Connecting the device to an account on the website. The agent does it; the two talk through files in ``~/.sensepath``.

``connect-request.json``: written here when the person presses the button. ``connection.json``: the agent's answers to it.
"""

from __future__ import annotations

import json
import os
import time
import uuid
from collections.abc import Callable
from pathlib import Path

#: The website answers in a moment. After this a person who hears nothing wonders whether the button works.
SLOW_SECONDS = 10.0
#: After this the agent is not there: its longest wait for the network is 30 seconds.
SILENT_SECONDS = 45.0

#: The agent's word -> the sentence about it (speech_text.TEXTS).
SENTENCES = {
    "visible": "visible",
    "paired": "connected",
    "expired": "nobodyConnected",
    "offline": "noInternet",
    "refused": "siteRefused",
}


class Connection:
    def __init__(self, home: Path, clock: Callable[[], float] = time.monotonic) -> None:
        self._home = home
        self._clock = clock
        self._request: str | None = None
        self._asked = 0.0
        #: The last thing the person was told about the request.
        self._told: str | None = None

    def ask(self) -> None:
        """Asks the agent to make the device visible on the website; ``news`` tells what comes of it."""
        self._request, self._asked, self._told = uuid.uuid4().hex, self._clock(), None
        _write(self._home / "connect-request.json", {"id": self._request, "at": time.time()})

    def news(self) -> tuple[str, str] | None:
        """What the person has not heard yet: the key of a sentence and the name the website shows."""
        if self._request is None:
            return None
        answer = _read(self._home / "connection.json")
        if answer.get("id") == self._request and answer.get("state") in SENTENCES:
            if answer["state"] != "visible":
                self._request = None
            return self._tell(SENTENCES[answer["state"]], answer.get("name", ""))
        waited = self._clock() - self._asked
        if waited > SILENT_SECONDS:
            self._request = None
            return self._tell("agentSilent")
        return self._tell("stillConnecting") if waited > SLOW_SECONDS else None

    def paired(self) -> bool:
        return bool(_read(self._home / "device.json").get("ownerId"))

    def _tell(self, sentence: str, name: str = "") -> tuple[str, str] | None:
        if sentence == self._told:
            return None
        self._told = sentence
        return sentence, name


def _read(path: Path) -> dict:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):  # none yet, or the agent is writing it now
        return {}
    return value if isinstance(value, dict) else {}


def _write(path: Path, value: dict) -> None:
    half = path.with_name(f".{path.name}.tmp")
    half.write_text(json.dumps(value), encoding="utf-8")
    os.replace(half, path)
