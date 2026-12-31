"""``sensepath-runtime``: runs the installed package.

sensepath-runtime                       # fake camera, printed speech: try it anywhere
sensepath-runtime --camera photo --photo table.jpg
sensepath-runtime --camera oak --speech piper --voices ~/piper-voices --vosk ~/vosk-model-uk
"""

from __future__ import annotations

import argparse
import logging
import os
import threading
import time
from collections.abc import Callable
from pathlib import Path

from .adapters.banknotes import BanknoteFinder
from .adapters.fake_camera import FakeCamera, fake_money, fake_reader
from .adapters.keyboard import run_keyboard
from .adapters.piper import NoVoiceError, PiperSpeaker, PrintSpeaker
from .adapters.text_reader import PageReader
from .connection import Connection
from .first_start import FirstStart
from .namer import Namer, NamingCamera, naming_finder
from .not_mine import NotMine
from .package import NoPackageError, Package, Settings, load_current, load_last_running
from .personal import ColorHistogramMatcher, PersonalItems, Strangers
from .ports import Camera, ItemFinder, Listener, Matcher, Speaker
from .runtime import MIN_VOLUME, Parts, Readers, Runtime
from .speech_text import Phrases

#: Enough for any of the sentences about a failed start.
SAY_WHY_SECONDS = 20

log = logging.getLogger(__name__)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="sensepath-runtime", description="SensePath wearable runtime")
    parser.add_argument("--home", default=os.environ.get("SENSEPATH_HOME", str(Path.home() / ".sensepath")))
    parser.add_argument("--camera", choices=("fake", "photo", "webcam", "oak"), default="fake")
    parser.add_argument("--photo", type=Path, help="with --camera photo: the picture to look at")
    parser.add_argument("--speech", choices=("print", "piper"), default="print")
    parser.add_argument("--voices", type=Path, default=Path.home() / "piper-voices", help="folder with Piper voice files")
    parser.add_argument("--vosk", type=Path, help="Vosk model folder; voice commands are off without it")
    args = parser.parse_args(argv)

    home = Path(args.home)
    try:
        runtime = _open_runtime(home, args)
    except NoPackageError:
        return _wait_for_package(home, args)
    except NoVoiceError as error:  # there is nothing to say it with
        print(error)
        return 2
    except CannotStartError as error:
        print(error)
        _say_why(home, args, error)
        return 2
    except Exception as error:
        _say_why(home, args, error)
        raise
    _begin(runtime)
    run_keyboard(runtime.gesture, lambda: runtime.stopped)
    return 0


def _wait_for_package(home: Path, args: argparse.Namespace) -> int:
    """A new device: it is connected to an account first, and the package comes from there."""

    def open_runtime() -> Runtime | None:
        try:
            return _open_runtime(home, args)
        except Exception as error:
            log.exception("the first package does not start")
            _say_why(home, args, error)
            return None

    settings = Settings.from_json({})
    try:
        speaker = _speaker(settings.voice, args)
    except NoVoiceError as error:
        print(error)
        return 2
    speaker.configure(settings.volume, settings.speech_rate)
    device = FirstStart(speaker, Connection(home), lambda: _installed(home), open_runtime, _begin)
    device.start()
    threading.Thread(target=device.keep_waiting, name="first-start", daemon=True).start()
    run_keyboard(device.gesture, lambda: device.stopped)
    return 0 if device.runtime or device.stopped else 2


def _installed(home: Path) -> str:
    try:
        return (home / "current.json").read_text(encoding="utf-8")  # with the time, so the same package again is news, too
    except FileNotFoundError:
        return ""


def _open_runtime(home: Path, args: argparse.Namespace) -> Runtime:
    package, parts, refused = _start(home, args)
    listener: Listener | None = None
    if args.vosk:
        from .adapters.vosk_listener import VoskListener

        listener = VoskListener(args.vosk)

    updates = (lambda: load_current(home), lambda new: _open(new, args))
    return Runtime(package, parts.camera, parts.speaker, listener, home, parts.personal, updates, refused, _readers(args))


def _begin(runtime: Runtime) -> None:
    runtime.start()
    threading.Thread(target=runtime.keep_guiding, name="guide", daemon=True).start()


def _start(home: Path, args: argparse.Namespace) -> tuple[Package, Parts, str | None]:
    """The installed package or, when it does not start, the one that ran before, and the id of the refused one."""
    installed: Package | None = None
    try:
        installed = load_current(home)
        return installed, _open(installed, args), None
    except NoPackageError:
        raise
    except Exception as reason:  # whatever is wrong with it, the person must not be left without the device
        refused = installed.package_id if installed else ""
        try:
            previous = load_last_running(home)
            if previous.package_id == refused:
                raise reason
            parts = _open(previous, args)
        except Exception:
            raise reason from None
        log.exception("package %s does not start", refused or "in current.json")
        return previous, parts, refused


def _say_why(home: Path, args: argparse.Namespace, error: Exception) -> None:
    """A person who does not see the screen must hear that the device is on but does not work."""
    try:
        settings = load_current(home).settings
    except Exception:
        settings = Settings.from_json({})
    reason = "noCamera" if isinstance(error, NoCameraError) else "cannotStart"
    try:
        speaker = _speaker(settings.voice, args)
        speaker.configure(max(MIN_VOLUME, settings.volume), settings.speech_rate)
        speaker.say(Phrases(settings.language).text(reason))
        until = time.monotonic() + SAY_WHY_SECONDS
        while speaker.speaking() and time.monotonic() < until:
            time.sleep(0.1)
    except Exception:
        log.exception("cannot say why the device does not start")


class NoCameraError(Exception):
    """The camera is not connected or does not take the model."""


class CannotStartError(Exception):
    """The chosen camera and the package do not fit together."""


def _open(package: Package, args: argparse.Namespace) -> Parts:
    speaker = _speaker(package.settings.voice, args)
    matcher = _matcher(package)
    # The camera of the demonstration knows the names itself.
    namer = None if args.camera == "fake" else _namer(package)
    not_mine = NotMine(Path(args.home) / "not-mine")
    personal = PersonalItems.load(
        package.personal_path, matcher, _item_finder(package, namer), _strangers(package, matcher), not_mine
    )
    # The camera comes last: when something before it fails, nobody is left holding it.
    camera = _camera(package, args, namer is not None)
    return Parts(NamingCamera(camera, namer) if namer else camera, speaker, personal)


def _readers(args: argparse.Namespace) -> Readers:
    """The device is of use without them, so whatever is missing only turns its mode off."""
    if args.camera == "fake":
        return Readers(fake_reader, fake_money)
    return Readers(_open_reader("reading text", PageReader.open), _open_reader("recognising banknotes", BanknoteFinder.open))


def _open_reader[T](what: str, open_it: Callable[[], T]) -> T | None:
    try:
        return open_it()
    except Exception as reason:
        log.warning("%s is off: %s", what, reason)
        return None


def _speaker(voice: str, args: argparse.Namespace) -> Speaker:
    if args.speech == "piper":
        return PiperSpeaker(voice, args.voices, Path(args.home) / "speech")
    return PrintSpeaker()


def _camera(package: Package, args: argparse.Namespace, places: bool) -> Camera:
    if args.camera == "fake":
        return FakeCamera(package.labels)
    if args.camera == "oak":
        return _oak(package, places)

    if args.camera == "photo" and args.photo is None:
        raise CannotStartError("--camera photo needs --photo FILE")
    from .adapters.onnx_detector import OnnxDetector

    detector = OnnxDetector.open(package.onnx_path, package.labels, places)
    if args.camera == "photo":
        from .adapters.photo import PhotoCamera

        return PhotoCamera(detector, args.photo)
    from .adapters.webcam import WebcamCamera

    return WebcamCamera(detector)


def _oak(package: Package, places: bool) -> Camera:  # pragma: no cover - needs an OAK device
    from .adapters.oak import OakCamera
    from .adapters.onnx_detector import OnnxDetector

    model = package.blob_path or OnnxDetector.open(package.onnx_path, package.labels, places)
    try:
        return OakCamera(model, package.labels, places)
    except RuntimeError as error:  # all that DepthAI raises
        raise NoCameraError from error


def _namer(package: Package) -> Namer | None:
    """Without it the detector says itself what it sees: less exactly, but a blind person must not be left without an answer."""
    if package.namer is None:
        return None
    from .adapters.onnx_namer import open_namer

    try:
        return open_namer(package.namer, package.onnx_path, package.labels)
    except Exception as reason:
        log.warning("the detector names the things itself, which is less exact: %s", reason)
        return None


def _matcher(package: Package) -> Matcher:
    """What compares the person's own things. Without the package's model the device still works, only less exactly."""
    if package.personal_path is None or package.own_things is None:
        return ColorHistogramMatcher()
    from .adapters.patch_matcher import PatchMatcher

    try:
        return PatchMatcher.open(package.own_things)
    except Exception as reason:
        log.warning("own things are compared by colours only, which is less exact: %s", reason)
        return ColorHistogramMatcher()


def _strangers(package: Package, matcher: Matcher) -> Strangers | None:
    """Their limits were measured with the package's model, so the colours alone do without them."""
    if package.own_things is None or package.own_things.strangers is None or isinstance(matcher, ColorHistogramMatcher):
        return None
    return Strangers.load(package.own_things.strangers, matcher)


def _item_finder(package: Package, namer: Namer | None) -> ItemFinder | None:
    """Finds the person's own things on their reference photos with the package's own model."""
    if package.personal_path is None:
        return None
    from .adapters.onnx_detector import OnnxDetector

    try:
        detector = OnnxDetector.open(package.onnx_path, package.labels, places=namer is not None)
    except ImportError:
        print("onnxruntime is not installed: your own things are compared by whole photos, which is less exact")
        return None
    return naming_finder(detector.look, namer) if namer else detector.cut_out


if __name__ == "__main__":
    raise SystemExit(main())
