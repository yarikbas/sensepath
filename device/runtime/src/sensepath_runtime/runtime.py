"""The wearable's behaviour: modes, joystick actions, voice commands (decision 11.8).

Modes, switched with up/down: find things → what is around → settings (reading text joins when it works).
Left/right scroll inside a mode (in "find things": which class to look for); centre runs it.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path

from .package import Package
from .personal import PersonalItems
from .ports import Camera, CameraUnavailableError, Detection, Listener, Speaker
from .speech_text import Phrases

MODES = ("find", "around", "settings")
VOLUME_STEP = 10
#: Speech is the only way out of silence, so the volume never reaches zero.
MIN_VOLUME = 20

VOICE_COMMANDS: dict[str, dict[str, tuple[str, ...]]] = {
    "uk": {
        "around": ("що навколо", "що бачиш", "опиши"),
        "volumeUp": ("гучніше", "голосніше"),
        "volumeDown": ("тихіше",),
        "repeat": ("повтори", "ще раз"),
        "status": ("стан", "статус"),
        "cancel": ("стоп", "замовкни"),
        "powerOff": ("вимкнись", "вимкнути"),
        "find": ("знайди", "де", "шукай"),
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


class Runtime:
    def __init__(
        self,
        package: Package,
        camera: Camera,
        speaker: Speaker,
        listener: Listener | None,
        home: Path,
        personal: PersonalItems | None = None,
    ) -> None:
        self.package = package
        self.settings = package.settings
        self.phrases = Phrases(self.settings.language)
        self._camera = camera
        self._speaker = speaker
        self._listener = listener
        self._home = home
        self._personal = personal or PersonalItems.empty()
        self._mode = 0
        self._target = 0
        self._volume = max(MIN_VOLUME, self.settings.volume)
        self._last = ""
        self.stopped = False

    # ---- lifecycle ----

    def start(self) -> None:
        self._speaker.configure(self._volume, self.settings.speech_rate)
        state_file = self._home / "runtime.json"
        state = json.loads(state_file.read_text(encoding="utf-8")) if state_file.exists() else {}
        if not state.get("disclaimerHeard"):
            # Decision 11.7: the "not a medical device" warning is spoken on the very first start only.
            self._say(self.phrases.text("disclaimer"))
            state_file.write_text(json.dumps({**state, "disclaimerHeard": True}), encoding="utf-8")
        self._say(self.phrases.text("ready", mode=self.phrases.mode(MODES[self._mode])))

    # ---- input ----

    def gesture(self, gesture: str) -> None:
        action = self.settings.gesture_actions.get(gesture)
        if action:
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
            labels = self._targets()
            if not labels:
                self._say(self.phrases.text("noClasses"))
                return
            self._find(labels[self._target])
        else:
            self._say(self.phrases.text("settingsSummary", rate=self.settings.speech_rate, volume=self._volume))

    def _on_volumeUp(self) -> None:  # noqa: N802
        self._change_volume(VOLUME_STEP)

    def _on_volumeDown(self) -> None:  # noqa: N802
        self._change_volume(-VOLUME_STEP)

    def _on_cancel(self) -> None:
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
                label = self._label_named(text.split(f" {word} ", 1)[1])
                if label is not None:
                    self._find(label)
                    return
        for action in ("around", "volumeUp", "volumeDown", "repeat", "status", "cancel", "powerOff"):
            if any(f" {phrase} " in text for phrase in commands[action]):
                if action == "around":
                    self._describe()
                else:
                    self.action(action)
                return
        self._say(self.phrases.text("notUnderstood"))

    def _label_named(self, words: str) -> str | None:
        words = words.strip()
        for label in self._targets():
            if self.phrases.name(label).lower() in words or label in words:
                return label
        return None

    def _targets(self) -> tuple[str, ...]:
        active = self.settings.active_classes
        return tuple(label for label in self.package.labels if not active or label in active)

    def _switch_mode(self, step: int) -> None:
        self._mode = (self._mode + step) % len(MODES)
        self._say(_capital(self.phrases.mode(MODES[self._mode])) + ".")

    def _scroll(self, step: int) -> None:
        labels = self._targets()
        if MODES[self._mode] != "find" or not labels:
            self._say(self.phrases.text("nothingToScroll"))
            return
        self._target = (self._target + step) % len(labels)
        self._say(_capital(self.phrases.name(labels[self._target])) + ".")

    def _change_volume(self, step: int) -> None:
        self._volume = max(MIN_VOLUME, min(100, self._volume + step))
        self._speaker.configure(self._volume, self.settings.speech_rate)
        self._say(self.phrases.text("volume", volume=self._volume))

    def _describe(self) -> None:
        self._look(lambda seen: self.phrases.describe(seen, self.settings))

    def _find(self, label: str) -> None:
        self._look(lambda seen: self.phrases.find(label, seen, self.settings))

    def _look(self, sentence: Callable[[list[Detection]], str]) -> None:
        try:
            seen = self._seen()
        except CameraUnavailableError as error:
            self._say(self.phrases.text(error.phrase))
            return
        self._say(sentence(seen))

    def _seen(self) -> list[Detection]:
        """What the camera sees, with the user's own items named ("мої ключі")."""
        return self._personal.identify(self._camera.latest())

    def _say(self, text: str) -> None:
        self._last = text
        self._speaker.say(text)


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]
