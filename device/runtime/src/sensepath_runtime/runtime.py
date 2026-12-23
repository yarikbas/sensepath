"""The wearable's behaviour: modes, joystick actions, voice commands (decision 11.8).

Modes, switched with up/down: find things → what is around → settings (reading text joins when it works).
Left/right scroll inside a mode (in "find things": which class to look for); centre runs it.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from .package import NoPackageError, Package
from .personal import PersonalItems
from .ports import Camera, CameraUnavailableError, Detection, Listener, Speaker
from .speech_text import Phrases
from .spoken_names import SpokenNames

log = logging.getLogger(__name__)

MODES = ("find", "around", "settings")
VOLUME_STEP = 10
#: Speech is the only way out of silence, so the volume never reaches zero.
MIN_VOLUME = 20
#: How long "repeat to turn off" waits for the second time.
OFF_SECONDS = 10.0

VOICE_COMMANDS: dict[str, dict[str, tuple[str, ...]]] = {
    "uk": {
        "around": ("що навколо", "що бачиш", "опиши"),
        "volumeUp": ("гучніше", "голосніше"),
        "volumeDown": ("тихіше",),
        "repeat": ("повтори", "ще раз"),
        "status": ("стан", "статус"),
        "cancel": ("стоп", "замовкни"),
        "powerOff": ("вимкнись", "вимкнути"),
        "find": ("знайди", "знайти", "де", "шукай"),
    },
    "en": {
        "around": ("what is around", "what do you see", "describe"),
        "volumeUp": ("louder",),
        "volumeDown": ("quieter",),
        "repeat": ("repeat", "again"),
        "status": ("status",),
        "cancel": ("stop", "quiet"),
        "powerOff": ("turn off", "power off"),
        "find": ("find", "where is", "where are"),
    },
}


@dataclass(frozen=True)
class Target:
    """What "find things" can look for: any thing of a class or, with a name, the person's own one."""

    label: str
    own: str | None = None


@dataclass(frozen=True)
class Parts:
    """What is built anew for every package: they hold its model, its voice and its photos."""

    camera: Camera
    speaker: Speaker
    personal: PersonalItems


#: How to read the package that is installed now, and how to build the parts for a package.
Updates = tuple[Callable[[], Package], Callable[[Package], Parts]]

#: These must work at once, so they never wait for an update.
URGENT = ("cancel", "powerOff", "volumeUp", "volumeDown")


class Runtime:
    def __init__(
        self,
        package: Package,
        camera: Camera,
        speaker: Speaker,
        listener: Listener | None,
        home: Path,
        personal: PersonalItems | None = None,
        updates: Updates | None = None,
        refused: str | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """``refused``: the id of the installed package when it did not start and ``package`` is the one before it."""
        self._listener = listener
        self._home = home
        self._updates = updates
        self._refused = refused
        self._mode = 0
        self._last = ""
        self._clock = clock
        #: When the person was asked whether to turn off; None once anything else has happened.
        self._asked_off: float | None = None
        self._volume = max(MIN_VOLUME, package.settings.volume)
        self.stopped = False
        #: A new package is being loaded in another thread.
        self.updating = False
        self._lock = threading.RLock()
        self._use(package, Parts(camera, speaker, personal or PersonalItems.empty()))

    def _use(self, package: Package, parts: Parts) -> None:
        self.package = package
        self.settings = package.settings
        self.phrases = Phrases(self.settings.language, package.names)
        self._camera, self._speaker, self._personal = parts.camera, parts.speaker, parts.personal
        self._targets = self._things_to_find()
        # When a request fits both «моя картка» and «банківська картка», the first one wins: without "my" any will do.
        any_first = sorted(self._targets, key=lambda target: target.own is not None)
        self._spoken = SpokenNames(self.phrases.language, {target: self._name(target) for target in any_first})
        self._target = 0

    # ---- lifecycle ----

    def start(self) -> None:
        self._speaker.configure(self._volume, self.settings.speech_rate)
        # Said in one go: the next thing said cuts the one before it short.
        said = []
        first = not self._disclaimer_heard()
        if first:
            # Decision 11.7: the "not a medical device" warning is spoken on the very first start only.
            said.append(self.phrases.text("disclaimer"))
        if self._refused is not None:
            said.append(self.phrases.text("updateRefused"))
        said.append(self.phrases.text("ready", mode=self.phrases.mode(MODES[self._mode])))
        self._say(" ".join(said))
        if first:
            self._write("runtime.json", {"disclaimerHeard": True})
        self._tell_agent()

    def _start_update(self) -> bool:
        """Takes the package the agent has installed meanwhile. Only when the person presses something, never while
        they walk in silence. True when there is one."""
        if self._updates is None:
            return False
        try:
            new = self._updates[0]()
        except (NoPackageError, OSError, ValueError, KeyError):
            log.exception("cannot read the installed package")
            return False
        if new.package_id in (self.package.package_id, self._refused):
            return False
        self._say(self.phrases.text("updating"))
        self.updating = True
        # Loading takes seconds, and stop, volume and power off must work meanwhile.
        threading.Thread(target=self._update, args=(new, self._updates[1]), name="update", daemon=True).start()
        return True

    def _update(self, new: Package, build: Callable[[Package], Parts]) -> None:
        # One program at a time can hold the camera, so the old one is closed first.
        self._camera.close()
        for package, answer in ((new, "updated"), (self.package, "updateRefused")):
            try:
                parts = build(package)
            except Exception:  # whatever is wrong with the new model, the person must not lose the device
                log.exception("package %s does not start", package.package_id)
                self._refused = new.package_id
                continue
            self._finish_update(package, parts, answer)
            return
        with self._lock:
            if not self.stopped:
                self._say(self.phrases.text("nothingStarts"))
            self.stopped = True
            self.updating = False

    def _finish_update(self, package: Package, parts: Parts, answer: str) -> None:
        with self._lock:
            if self.stopped:
                self.updating = False
                parts.camera.close()
                return
            self._speaker.stop()
            if package.settings.volume != self.settings.volume:  # otherwise the one set with the joystick stays
                self._volume = max(MIN_VOLUME, package.settings.volume)
            self._use(package, parts)
            self._tell_agent()
            self._speaker.configure(self._volume, self.settings.speech_rate)
            self._say(self.phrases.text(answer))
            self.updating = False

    def _tell_agent(self) -> None:
        """The agent removes old packages, but not the one to go back to when a new one does not start."""
        self._write("running.json", {"packageId": self.package.package_id})

    def _disclaimer_heard(self) -> bool:
        try:
            return bool(json.loads((self._home / "runtime.json").read_text(encoding="utf-8")).get("disclaimerHeard"))
        except (OSError, ValueError, AttributeError):  # no file yet, or damaged by a power cut: better heard twice
            return False

    def _write(self, name: str, value: dict) -> None:
        """Renamed into place, so that nobody, not even after a power cut, reads half of it."""
        try:
            half = self._home / f".{name}.tmp"
            half.write_text(json.dumps(value), encoding="utf-8")
            os.replace(half, self._home / name)
        except OSError:  # a full disk is no reason to stop speaking
            log.exception("cannot write %s", name)

    # ---- input ----

    def gesture(self, gesture: str) -> None:
        with self._lock:
            action = self.settings.gesture_actions.get(gesture)
            if action is None or self.stopped:
                return
            if action not in URGENT:
                if self.updating:
                    self._say(self.phrases.text("updating"))
                    return
                if self._start_update():
                    return
            self.action(action)

    def action(self, action: str) -> None:
        handler = getattr(self, f"_on_{action}", None)
        if handler is not None:
            handler()

    # ---- actions ----

    def _on_previousMode(self) -> None:  # noqa: N802 - names follow the joystick action ids
        self._switch_mode(-1)

    def _on_nextMode(self) -> None:  # noqa: N802
        self._switch_mode(1)

    def _on_scrollBack(self) -> None:  # noqa: N802
        self._scroll(-1)

    def _on_scrollForward(self) -> None:  # noqa: N802
        self._scroll(1)

    def _on_confirm(self) -> None:
        mode = MODES[self._mode]
        if mode == "around":
            self._describe()
        elif mode == "find":
            if not self._targets:
                self._say(self.phrases.text("noClasses"))
                return
            self._find(self._targets[self._target])
        else:
            self._say(self.phrases.text("settingsSummary", rate=self.settings.speech_rate, volume=self._volume))

    def _on_volumeUp(self) -> None:  # noqa: N802
        self._change_volume(VOLUME_STEP)

    def _on_volumeDown(self) -> None:  # noqa: N802
        self._change_volume(-VOLUME_STEP)

    def _on_cancel(self) -> None:
        self._asked_off = None
        self._speaker.stop()

    def _on_repeat(self) -> None:
        if self._last:
            self._say(self._last)

    def _on_status(self) -> None:
        self._say(
            self.phrases.text(
                "status",
                mode=self.phrases.mode(MODES[self._mode]),
                model=self.package.model_version,
                config=self.package.config_version,
            )
        )

    def _on_powerOff(self) -> None:  # noqa: N802
        # A long press in a pocket or a misheard word must not leave a blind person without the device in the street.
        asked = self._asked_off
        if asked is None or self._clock() - asked > OFF_SECONDS:
            self._say(self.phrases.text("askPowerOff"))
            self._asked_off = self._clock()
            return
        self._say(self.phrases.text("powerOff"))
        self.stopped = True

    def _on_pushToTalk(self) -> None:  # noqa: N802
        if self._listener is None:
            self._say(self.phrases.text("noMicrophone"))
            return
        self._voice(self._listener.listen_once())

    # ---- helpers ----

    def _voice(self, transcript: str) -> None:
        text = " " + " ".join(transcript.lower().split()) + " "
        commands = VOICE_COMMANDS.get(self.phrases.language, VOICE_COMMANDS["uk"])
        for word in commands["find"]:
            if f" {word} " in text:
                wanted = text.split(f" {word} ", 1)[1]
                target = self._spoken.find(wanted)
                if target is not None:
                    self._find(target, asked_for_own=self._spoken.asks_for_own(wanted, target))
                    return
        for action in ("around", "volumeUp", "volumeDown", "repeat", "status", "cancel", "powerOff"):
            if any(f" {phrase} " in text for phrase in commands[action]):
                if action == "around":
                    self._describe()
                else:
                    self.action(action)
                return
        self._say(self.phrases.text("notUnderstood"))

    def _things_to_find(self) -> tuple[Target, ...]:
        """The person's own things come first: they are asked for most."""
        active = self.settings.active_classes
        labels = [label for label in self.package.labels if not active or label in active]
        own = [Target(item.class_key, item.name) for item in self._personal.items if item.class_key in labels]
        return (*own, *(Target(label) for label in labels))

    def _name(self, target: Target) -> str:
        return self.phrases.own_name(target.own) if target.own else self.phrases.name(target.label)

    def _switch_mode(self, step: int) -> None:
        self._mode = (self._mode + step) % len(MODES)
        self._say(_capital(self.phrases.mode(MODES[self._mode])) + ".")

    def _scroll(self, step: int) -> None:
        if MODES[self._mode] != "find" or not self._targets:
            self._say(self.phrases.text("nothingToScroll"))
            return
        self._target = (self._target + step) % len(self._targets)
        self._say(_capital(self._name(self._targets[self._target])) + ".")

    def _change_volume(self, step: int) -> None:
        self._volume = max(MIN_VOLUME, min(100, self._volume + step))
        self._speaker.configure(self._volume, self.settings.speech_rate)
        self._say(self.phrases.text("volume", volume=self._volume))

    def _describe(self) -> None:
        self._look(lambda seen: self.phrases.describe(seen, self.settings))

    def _find(self, target: Target, asked_for_own: bool = False) -> None:
        own = [target.own] if target.own else []
        if asked_for_own and not own:
            # «Мої ключі» also stands for things with other names: «ключі від дачі».
            own = [t.own for t in self._targets if t.own and t.label == target.label]
        self._look(lambda seen: self.phrases.find(target.label, seen, self.settings, own, asked_for_own))

    def _look(self, sentence: Callable[[list[Detection]], str]) -> None:
        try:
            seen = self._seen()
        except CameraUnavailableError as error:
            self._say(self.phrases.text(error.phrase))
            return
        self._say(sentence(seen))

    def _seen(self) -> list[Detection]:
        """What the camera sees, with the user's own items named ("мої ключі")."""
        # What will not be spoken of must not take the name from the thing that will.
        return self._personal.identify([d for d in self._camera.latest() if d.confidence >= self.settings.threshold])

    def _say(self, text: str) -> None:
        self._asked_off = None
        self._last = text
        self._speaker.say(text)


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]
