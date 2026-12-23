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
from pathlib import Path

from .adapters.fake_camera import FakeCamera
from .adapters.keyboard import run_keyboard
from .adapters.piper import NoVoiceError, PiperSpeaker, PrintSpeaker
from .package import NoPackageError, Package, load_current, load_last_running
from .personal import ColorHistogramMatcher, PersonalItems, Strangers
from .ports import Camera, ItemFinder, Listener, Matcher, Speaker
from .runtime import Parts, Runtime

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
        package, parts, refused = _start(home, args)
    except (NoPackageError, NoVoiceError, CannotStartError) as error:
        print(error)
        return 2

    listener: Listener | None = None
    if args.vosk:
        from .adapters.vosk_listener import VoskListener

        listener = VoskListener(args.vosk)

    updates = (lambda: load_current(home), lambda new: _open(new, args))
    runtime = Runtime(package, parts.camera, parts.speaker, listener, home, parts.personal, updates, refused)
    runtime.start()
    threading.Thread(target=runtime.keep_guiding, name="guide", daemon=True).start()
    run_keyboard(runtime.gesture, lambda: runtime.stopped)
    return 0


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


class CannotStartError(Exception):
    """The chosen camera and the package do not fit together."""


def _open(package: Package, args: argparse.Namespace) -> Parts:
    speaker: Speaker = PrintSpeaker()
    if args.speech == "piper":
        speaker = PiperSpeaker(package.settings.voice, args.voices, Path(args.home) / "speech")
    matcher = _matcher(package)
    personal = PersonalItems.load(package.personal_path, matcher, _item_finder(package), _strangers(package, matcher))
    # The camera comes last: when something before it fails, nobody is left holding it.
    return Parts(_camera(package, args), speaker, personal)


def _camera(package: Package, args: argparse.Namespace) -> Camera:
    if args.camera == "fake":
        return FakeCamera(package.labels)
    if args.camera == "oak":
        if package.blob_path is None:
            raise CannotStartError("This package has no OAK blob; use --camera webcam")
        return _oak(package)

    if args.camera == "photo" and args.photo is None:
        raise CannotStartError("--camera photo needs --photo FILE")
    from .adapters.onnx_detector import OnnxDetector

    detector = OnnxDetector.open(package.onnx_path, package.labels)
    if args.camera == "photo":
        from .adapters.photo import PhotoCamera

        return PhotoCamera(detector, args.photo)
    from .adapters.webcam import WebcamCamera

    return WebcamCamera(detector)


def _oak(package: Package) -> Camera:  # pragma: no cover - needs an OAK device
    from .adapters.oak import OakCamera

    assert package.blob_path is not None
    return OakCamera(package.blob_path, package.labels)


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


def _item_finder(package: Package) -> ItemFinder | None:
    """Finds the person's own things on their reference photos with the package's own model."""
    if package.personal_path is None:
        return None
    from .adapters.onnx_detector import OnnxDetector

    try:
        return OnnxDetector.open(package.onnx_path, package.labels).cut_out
    except ImportError:
        print("onnxruntime is not installed: your own things are compared by whole photos, which is less exact")
        return None


if __name__ == "__main__":
    raise SystemExit(main())
