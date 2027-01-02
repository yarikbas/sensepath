"""What the device does until it has a package: connects to an account and waits, then hands over to the runtime.

There are no settings yet, so the gestures are the default ones, in Ukrainian.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable

from .connection import Connection
from .ports import Speaker
from .runtime import OFF_SECONDS, Runtime
from .speech_text import Phrases

TICK_SECONDS = 0.5

log = logging.getLogger(__name__)


class FirstStart:
    def __init__(
        self,
        speaker: Speaker,
        connection: Connection,
        installed: Callable[[], str],
        open_runtime: Callable[[], Runtime | None],
        begin: Callable[[Runtime], None],
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """``installed``: changes with every installed package, empty without one.
        ``open_runtime``: loads the package that has come, or says why it does not start and gives None."""
        self._speaker = speaker
        self._connection = connection
        self._installed = installed
        #: The package that did not start: only another one is worth a try.
        self._failed = ""
        self._open_runtime = open_runtime
        self._begin = begin
        self._clock = clock
        self._phrases = Phrases("uk")
        self._last = ""
        self._asked_off: float | None = None
        self._opening = False
        self._stopped = False
        self._lock = threading.RLock()
        #: Once there is a package, everything is up to it.
        self.runtime: Runtime | None = None

    @property
    def stopped(self) -> bool:
        return self.runtime.stopped if self.runtime else self._stopped

    def start(self) -> None:
        self._say(self._what_to_do())

    def keep_waiting(self) -> None:
        """Runs in its own thread until there is a package or the device is turned off."""
        while self.runtime is None and not self._stopped:
            time.sleep(TICK_SECONDS)
            try:
                self.tick()
            except Exception:
                log.exception("cannot wait for a package")

    def tick(self) -> None:
        with self._lock:
            # A sentence that tells what to do is worth more than one that comes half a second earlier.
            if self._stopped or self._speaker.speaking():
                return
            news = self._connection.news()
            if news:
                sentence, name = news
                more = f" {self._phrases.text('loadPackage')}" if sentence == "connected" else ""
                self._say(self._phrases.text(sentence, name=name) + more)
                return
            installed = self._installed()
            if installed in ("", self._failed):
                return
            self._opening = True
            self._say(self._phrases.text("packageCame"))
        # Takes seconds: turning off must work meanwhile.
        runtime = self._open_runtime()
        while runtime and self._speaker.speaking() and not self._stopped:
            time.sleep(0.1)
        with self._lock:
            self._opening = False
            if self._stopped:
                return
            if runtime is None:
                self._failed = installed
                self._say(self._what_to_do())
                return
            self.runtime = runtime
        self._begin(runtime)

    def gesture(self, gesture: str) -> None:
        if self.runtime:
            self.runtime.gesture(gesture)
            return
        with self._lock:
            if self._stopped:
                return
            if gesture == "long-center":
                self._power_off()
            elif gesture == "hold-left":
                self._speaker.stop()
            elif gesture == "hold-right":
                self._say(self._last)
            elif self._opening:
                self._say(self._phrases.text("packageCame"))
            elif gesture == "center":
                self._say(self._phrases.text("connecting"))
                self._connection.ask()
            else:
                self._say(self._what_to_do())

    def _what_to_do(self) -> str:
        if self._failed:
            return self._phrases.text("loadAnother")
        return self._phrases.text("loadPackageFirst" if self._connection.paired() else "connectFirst")

    def _power_off(self) -> None:
        if self._asked_off is not None and self._clock() - self._asked_off <= OFF_SECONDS:
            self._say(self._phrases.text("powerOff"))
            self._stopped = True
            return
        self._say(self._phrases.text("askPowerOff"))
        self._asked_off = self._clock()

    def _say(self, text: str) -> None:
        self._asked_off = None
        self._last = text
        self._speaker.say(text)
