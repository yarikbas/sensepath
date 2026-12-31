"""The wearable's behaviour: modes, joystick actions, voice commands (decision 11.8).

Modes, switched with up/down: find things → what is around → read text → banknotes → settings →
connecting to the website. Reading and banknotes are left out where nothing is installed for them.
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

import numpy as np

from .connection import Connection
from .guide import SEARCH_SECONDS, Guide, Search
from .package import NoPackageError, Package
from .personal import PersonalItems
from .ports import (
    BanknoteReader,
    Camera,
    CameraUnavailableError,
    Detection,
    Listener,
    MicrophoneUnavailableError,
    Speaker,
    TextReader,
)
from .speech_text import Phrases, choose
from .spoken_names import SpokenNames
from .what_can_be_said import what_can_be_said

log = logging.getLogger(__name__)

MODES = ("find", "around", "read", "money", "settings", "connect")
VOLUME_STEP = 10
#: Speech is the only way out of silence, so the volume never reaches zero.
MIN_VOLUME = 20
#: How long "repeat to turn off" waits for the second time.
OFF_SECONDS = 10.0
#: How often the device looks where the thing is that it leads to.
GUIDE_SECONDS = 0.5
#: «Це не мої» is about the thing the device has named, if that was not longer ago.
NOT_MINE_SECONDS = 60.0
#: An own thing is judged by so many pictures before the answer, taken this far apart: the next one would show the same.
FRAMES = 3
FRAME_SECONDS = 0.3
#: A slow detector may have no newer picture by then. It is asked again so often, and all the waiting for one answer ends here.
CHECK_SECONDS = 0.1
SLOW_SECONDS = 2.0

#: Any of these inside what was heard is enough; they are also what the recogniser listens for (``what_can_be_said``), so
#: whole phrases stand here next to their only word that matters.
VOICE_COMMANDS: dict[str, dict[str, tuple[str, ...]]] = {
    "uk": {
        "read": ("прочитай", "читай", "що написано"),
        "money": ("купюра", "купюри", "купюру", "банкнота", "банкноти", "гроші", "грошей", "яка це купюра"),
        "around": ("що навколо", "що переді мною", "що бачиш", "опиши", "опишіть", "розкажи"),
        "volumeUp": ("гучніше", "голосніше"),
        "volumeDown": ("тихіше",),
        "repeat": ("повтори", "ще раз"),
        "check": ("перевір пристрій", "перевірка", "самоперевірка"),
        "status": ("стан", "статус"),
        "cancel": ("стоп", "замовкни", "зупинись", "досить", "годі"),
        "connect": ("під'єднати", "під'єднати пристрій", "під'єднай пристрій", "покажи себе на сайті"),
        "powerOff": ("вимкнись", "вимкнути", "вимкни", "вимкни пристрій"),
        "notMine": (
            *("не мій", "не моя", "не моє", "не мої", "чужий", "чужа", "чуже", "чужі"),
            *("це не мій", "це не моя", "це не моє", "це не мої"),
        ),
        "mineAfterAll": ("таки мій", "таки моя", "таки моє", "таки мої"),
        "find": ("знайди", "знайти", "де", "шукай"),
    },
    "en": {
        "read": ("read", "what is written"),
        "money": ("banknote", "banknotes", "money"),
        "around": ("what is around", "what is in front of me", "what do you see", "describe"),
        "volumeUp": ("louder",),
        "volumeDown": ("quieter",),
        "repeat": ("repeat", "again"),
        "check": ("check the device", "self check"),
        "status": ("status",),
        "cancel": ("stop", "quiet"),
        "connect": ("connect the device", "show yourself on the website"),
        "powerOff": ("turn off", "power off"),
        "notMine": ("not mine", "this is not mine"),
        "mineAfterAll": ("mine after all",),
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


@dataclass(frozen=True)
class Readers:
    """What looks closer at one picture when asked. The same for every package."""

    text: TextReader | None = None
    money: BanknoteReader | None = None


#: How to read the package that is installed now, and how to build the parts for a package.
Updates = tuple[Callable[[], Package], Callable[[Package], Parts]]

#: These must work at once, so they never wait for an update.
URGENT = ("cancel", "powerOff", "volumeUp", "volumeDown")
#: After these the device still leads to the thing.
WHILE_GUIDING = ("volumeUp", "volumeDown", "repeat", "pushToTalk")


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
        readers: Readers | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """``refused``: the id of the installed package when it did not start and ``package`` is the one before it.
        ``readers``: the modes of those that are missing are left out."""
        self._listener = listener
        self._home = home
        self._updates = updates
        self._connection = Connection(home, clock)
        self._refused = refused
        self._readers = readers or Readers()
        missing = {mode for mode, reader in (("read", self._readers.text), ("money", self._readers.money)) if reader is None}
        self._modes = tuple(mode for mode in MODES if mode not in missing)
        self._mode = 0
        self._last = ""
        #: The last sentence as speech, when it was ready before it was said: a page takes long to make again.
        self._last_play: Callable[[], None] | None = None
        self._clock = clock
        #: When the person was asked whether to turn off; None once anything else has happened.
        self._asked_off: float | None = None
        #: The camera was still starting when the person was told that the device is on.
        self._starting = False
        #: The answer about a picture that the person is waiting for; anything else they do calls it off.
        self._studying: object | None = None
        self._study_turn = threading.Lock()
        #: Leads to the thing the person has asked for.
        self._guide: Guide | None = None
        #: The own thing the device has spoken of last, what was asked for and when.
        self._named: tuple[Detection, Search, float] | None = None
        #: Where (0..1 across the picture) and when each thing was last seen, by class and own name.
        self._places: dict[tuple[str, str | None], tuple[float, float]] = {}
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
        self._expected = what_can_be_said(self.phrases.language, self._commands(), map(self._name, self._targets))
        self._target = 0
        self._guide = None
        self._studying = None
        self._named = None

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
        verdict = self._verdict()
        self._starting = verdict is None
        said.append(verdict or self.phrases.text("starting"))
        self._say(" ".join(said))
        if first:
            self._write("runtime.json", {"disclaimerHeard": True})
        self._tell_agent()

    def _verdict(self) -> str | None:
        """What the check at the start has shown (UC-01): ready, with limits or not ready. None: too early to tell."""
        try:
            self._camera.latest()
        except CameraUnavailableError as error:
            if error.phrase == "cameraStarting":
                return None
            return self.phrases.text("notReady", reason=self.phrases.text(error.phrase))
        works = self._listener is None or self._listener.hears()
        return self.phrases.text("ready" if works else "readyNoVoice", mode=self.phrases.mode(self._modes[self._mode]))

    def _finish_start(self) -> None:
        if self._speaker.speaking():
            return
        verdict = self._verdict()
        if verdict:
            self._starting = False
            self._say(verdict)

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
        self._studying = None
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
        """
        The agent removes old packages, but not the one to go back to when a new one does not start. It also tells
        the website which one did not.
        """
        refused = {"refused": self._refused} if self._refused is not None else {}
        self._write("running.json", {"packageId": self.package.package_id, **refused})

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
        if action not in WHILE_GUIDING:
            self._guide = None
            self._studying = None
        handler = getattr(self, f"_on_{action}", None)
        if handler is not None:
            handler()

    # ---- leading to a thing ----

    def keep_guiding(self) -> None:
        """Runs in its own thread until the device is turned off."""
        while not self.stopped:
            time.sleep(GUIDE_SECONDS)
            try:
                self.tick()
            except Exception:  # one bad picture must not end it for good
                log.exception("cannot guide")

    def tick(self) -> None:
        with self._lock:
            if self.updating or self.stopped:
                return
            if self._starting:
                self._finish_start()
                return
            # It never cuts a sentence short.
            if not self._speaker.speaking() and (news := self._connection.news()):
                sentence, name = news
                self._say(self.phrases.text(sentence, name=name))
                return
            guide = self._guide
            if guide is None:
                return
            try:
                seen = self._seen()
            except CameraUnavailableError as error:
                self._guide = None
                self._say(self.phrases.text(error.phrase))
                return
            said = guide.update(seen, self._clock(), may_speak=not self._speaker.speaking())
            if said:
                self._remember_named(guide)
                self._say(said)
            if guide.over:
                self._guide = None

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
        mode = self._modes[self._mode]
        if mode == "around":
            self._describe()
        elif mode == "read":
            self._read()
        elif mode == "money":
            self._recognise_money()
        elif mode == "find":
            if not self._targets:
                self._say(self.phrases.text("noClasses"))
                return
            self._find(self._targets[self._target])
        elif mode == "connect":
            self._on_connect()
        else:
            self._say(self.phrases.text("settingsSummary", rate=self.settings.speech_rate, volume=self._volume))

    def _on_connect(self) -> None:
        self._say(self.phrases.text("connecting"))
        try:
            self._connection.ask()
        except OSError:
            log.exception("cannot ask the agent to connect")
            self._say(self.phrases.text("agentSilent"))

    def _on_volumeUp(self) -> None:  # noqa: N802
        self._change_volume(VOLUME_STEP)

    def _on_volumeDown(self) -> None:  # noqa: N802
        self._change_volume(-VOLUME_STEP)

    def _on_cancel(self) -> None:
        self._asked_off = None
        self._speaker.stop()

    def _on_repeat(self) -> None:
        if self._last:
            self._say(self._last, self._last_play)

    def _on_status(self) -> None:
        self._say(
            self.phrases.text(
                "status",
                mode=self.phrases.mode(self._modes[self._mode]),
                model=self.package.model_version,
                config=self.package.config_version,
            )
        )

    def _on_check(self) -> None:
        said = []
        try:
            self._camera.latest()
            said.append(self.phrases.text("cameraWorks"))
        except CameraUnavailableError as error:
            said.append(self.phrases.text(error.phrase))
        # The question itself was heard with it.
        said.append(self.phrases.text("microphoneWorks"))
        said.append(self.phrases.text("knows", model=self.package.model_version, count=len(self.package.labels)))
        needed = self._personal.photos_needed()
        for problem in ("notOnPhotos", "moreSides"):
            if names := [item.name for item, need in needed if need == problem]:
                said.append(self.phrases.text(problem, names=", ".join(names)))
        self._say(" ".join(said))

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
        self._speaker.stop()  # otherwise the device would hear itself
        try:
            heard = self._listener.listen_once(self._expected)
        except MicrophoneUnavailableError:
            log.exception("the microphone does not work")
            self._say(self.phrases.text("noSound"))
            return
        self._voice(heard)

    # ---- helpers ----

    def _voice(self, transcript: str) -> None:
        text = " " + " ".join(transcript.lower().split()) + " "
        commands = self._commands()
        for word in commands["find"]:
            if f" {word} " in text:
                wanted = text.split(f" {word} ", 1)[1]
                target = self._spoken.find(wanted)
                if target is not None:
                    self._find(target, asked_for_own=self._spoken.asks_for_own(wanted, target))
                    return
        # «Це не мої гроші» is not a question about banknotes.
        for action in ("mineAfterAll", "notMine", *(name for name in commands if name != "find")):
            if any(f" {phrase} " in text for phrase in commands[action]):
                if action == "around":
                    self._describe()
                elif action == "read":
                    self._read()
                elif action == "money":
                    self._recognise_money()
                elif action == "notMine":
                    self._not_mine()
                elif action == "mineAfterAll":
                    self._say(self.phrases.text("mineAfterAll" if self._personal.take_back() else "nothingToTakeBack"))
                else:
                    self.action(action)
                return
        self._say(self.phrases.text("notUnderstood"))

    def _commands(self) -> dict[str, tuple[str, ...]]:
        return VOICE_COMMANDS.get(self.phrases.language, VOICE_COMMANDS["uk"])

    def _not_mine(self) -> None:
        """The thing just named is another person's: it is remembered, and the search goes on."""
        named, self._named = self._named, None
        if named is None or self._clock() - named[2] > NOT_MINE_SECONDS or not self._personal.refuse(named[0]):
            self._say(self.phrases.text("askFirst"))
            return
        search = named[1]
        self._places.pop((named[0].label, named[0].name), None)  # that was not where the own thing is
        self._look(lambda seen: self.phrases.text("notMine") + " " + self._answer(search, seen), closely=search)

    def _remember_named(self, guide: Guide) -> None:
        """That it is out of view now changes nothing: the person may have picked it up to look at it."""
        if guide.told and guide.told.name:
            self._named = guide.told, guide.search, self._clock()

    def _things_to_find(self) -> tuple[Target, ...]:
        """The person's own things come first: they are asked for most."""
        active = self.settings.active_classes
        labels = [label for label in self.package.labels if not active or label in active]
        own = [Target(item.class_key, item.name) for item in self._personal.items if item.class_key in labels]
        return (*own, *(Target(label) for label in labels))

    def _name(self, target: Target) -> str:
        return self.phrases.own_name(target.own) if target.own else self.phrases.name(target.label)

    def _switch_mode(self, step: int) -> None:
        self._mode = (self._mode + step) % len(self._modes)
        self._say(_capital(self.phrases.mode(self._modes[self._mode])) + ".")

    def _scroll(self, step: int) -> None:
        if self._modes[self._mode] != "find" or not self._targets:
            self._say(self.phrases.text("nothingToScroll"))
            return
        self._target = (self._target + step) % len(self._targets)
        self._say(_capital(self._name(self._targets[self._target])) + ".")

    def _change_volume(self, step: int) -> None:
        self._volume = max(MIN_VOLUME, min(100, self._volume + step))
        self._speaker.configure(self._volume, self.settings.speech_rate)
        self._say(self.phrases.text("volume", volume=self._volume))

    def _describe(self) -> None:
        self._guide = None
        self._studying = None
        self._named = None
        self._look(lambda seen: self.phrases.describe(seen, self.settings))

    def _read(self) -> None:
        reader = self._readers.text
        if reader is None:
            self._say(self.phrases.text("cannotReadHere"))
            return
        self._study("reading", lambda picture: self.phrases.page(reader(picture)))

    def _recognise_money(self) -> None:
        reader = self._readers.money
        if reader is None:
            self._say(self.phrases.text("cannotSeeMoney"))
            return
        self._study("lookingAtMoney", lambda picture: self.phrases.money(reader(picture), self.settings))

    def _study(self, meanwhile: str, answer: Callable[[np.ndarray], str]) -> None:
        """Looks at a full-size picture for a second or two; "stop" must work meanwhile, so another thread does it."""
        self._guide = None
        self._say(self.phrases.text(meanwhile))
        self._studying = wanted = object()
        work = (self._camera, self._speaker, answer, wanted)
        threading.Thread(target=self._study_picture, args=work, name="study", daemon=True).start()

    def _study_picture(self, camera: Camera, speaker: Speaker, answer: Callable[[np.ndarray], str], wanted: object) -> None:
        # One picture at a time: those called off meanwhile must not take the processor from the one that is wanted.
        with self._study_turn:
            if self._studying is not wanted:
                return
            try:
                said = answer(camera.picture())
            except CameraUnavailableError as error:
                said = self.phrases.text(error.phrase)
            except Exception:
                log.exception("cannot study the picture")
                said = self.phrases.text("cannotRead")
            if self._studying is not wanted:
                return
            # A long page is not turned into speech at once either.
            play = speaker.prepare(said)
        with self._lock:
            if self._studying is wanted and not self.stopped:
                self._studying = None
                self._say(said, play)

    def _find(self, target: Target, asked_for_own: bool = False) -> None:
        own = [target.own] if target.own else []
        if asked_for_own and not own:
            # «Мої ключі» also stands for things with other names: «ключі від дачі».
            own = [t.own for t in self._targets if t.own and t.label == target.label]
        search = Search(target.label, tuple(own), asked_for_own)
        self._studying = None
        self._look(lambda seen: self._answer(search, seen), closely=search)

    def _answer(self, search: Search, seen: list[Detection]) -> str:
        now = self._clock()
        thing = choose(search.label, seen, self.settings.threshold, search.own)
        self._guide = Guide(search, thing, self.phrases, self.settings, now)
        self._named = None
        self._remember_named(self._guide)
        answer = self.phrases.find(search.label, seen, self.settings, search.own, search.asked_for_own)
        if thing:
            return answer
        place = self._last_place(search, now)
        if place:
            answer += " " + self.phrases.ago(now - place[1], place[0], self.settings)
        return answer + " " + self.phrases.text("searching")

    def _last_place(self, search: Search, now: float) -> tuple[float, float] | None:
        if search.owner_unknown:
            return None
        places = [
            place
            for (label, name), place in self._places.items()
            if label == search.label and (not search.own or name in search.own) and now - place[1] <= SEARCH_SECONDS
        ]
        return max(places, key=lambda place: place[1], default=None)

    def _look(self, sentence: Callable[[list[Detection]], str], closely: Search | None = None) -> None:
        """``closely``: when it is about an own thing and one of its kind is in view, takes several pictures."""
        try:
            picture = self._camera.latest()
            seen = self._with_names(picture)
            if closely and closely.own and _shows(seen, closely.label):
                checks = round(SLOW_SECONDS / CHECK_SECONDS)
                for _ in range(FRAMES - 1):
                    time.sleep(FRAME_SECONDS)
                    before, picture = picture, self._camera.latest()
                    while checks and _same_picture(picture, before):
                        time.sleep(CHECK_SECONDS)
                        checks -= 1
                        picture = self._camera.latest()
                    if _same_picture(picture, before):
                        break  # judged already, and by now the pictures before it may be forgotten
                    newer = self._with_names(picture)
                    if not _missed(newer, seen, closely):
                        seen = newer
        except CameraUnavailableError as error:
            self._guide = None
            self._say(self.phrases.text(error.phrase))
            return
        self._say(sentence(seen))

    def _seen(self) -> list[Detection]:
        """What the camera sees, with the user's own items named ("мої ключі")."""
        return self._with_names(self._camera.latest())

    def _with_names(self, found: list[Detection]) -> list[Detection]:
        # What will not be spoken of must not take the name from the thing that will.
        now = self._clock()
        seen = self._personal.identify([d for d in found if d.confidence >= self.settings.threshold], now)
        self._places.update({(d.label, d.name): (d.x, now) for d in seen})
        return seen

    def _say(self, text: str, play: Callable[[], None] | None = None) -> None:
        """``play``: the same text as speech, when it is ready already."""
        self._asked_off = None
        self._last, self._last_play = text, play
        if play:
            play()
        else:
            self._speaker.say(text)


def _shows(seen: list[Detection], label: str) -> bool:
    return any(thing.label == label for thing in seen)


def _same_picture(newer: list[Detection], before: list[Detection]) -> bool:
    """The camera gives the very same things until it has looked again."""
    return len(newer) == len(before) and all(a is b for a, b in zip(newer, before, strict=True))


def _missed(newer: list[Detection], before: list[Detection], search: Search) -> bool:
    """Whether the newer picture only lost the thing: one blurred picture does not make it disappear."""
    alike, alike_before = ([thing for thing in seen if thing.label == search.label] for seen in (newer, before))
    if not alike:
        return True
    own, own_before = (any(thing.name in search.own for thing in seen) for seen in (alike, alike_before))
    return len(alike) < len(alike_before) and own_before and not own


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]
