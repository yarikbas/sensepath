"""``sensepath-runtime``: runs the installed package.

sensepath-runtime                       # fake camera, printed speech: try it anywhere
sensepath-runtime --camera photo --photo table.jpg
sensepath-runtime --camera oak --speech piper --voices ~/piper-voices --vosk ~/vosk-model-uk
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from .adapters.fake_camera import FakeCamera
from .adapters.keyboard import run_keyboard
from .adapters.piper import NoVoiceError, PiperSpeaker, PrintSpeaker
from .package import NoPackageError, Package, load_current
from .personal import ColorHistogramEmbedder, PersonalItems
from .ports import Camera, ItemFinder, Listener, Speaker
from .runtime import Runtime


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
        package = load_current(home)
    except NoPackageError as error:
        print(error)
        return 2

    speaker: Speaker = PrintSpeaker()
    if args.speech == "piper":
        try:
            speaker = PiperSpeaker(package.settings.voice, args.voices, home / "speech")
        except NoVoiceError as error:
            print(error)
            return 2

    camera: Camera
    if args.camera == "oak":
        from .adapters.oak import OakCamera

        if package.blob_path is None:
            print("This package has no OAK blob; use --camera webcam")
            return 2
        camera = OakCamera(package.blob_path, package.labels)
    elif args.camera == "webcam":
        from .adapters.onnx_detector import OnnxDetector
        from .adapters.webcam import WebcamCamera

        camera = WebcamCamera(OnnxDetector.open(package.onnx_path, package.labels))
    elif args.camera == "photo":
        from .adapters.onnx_detector import OnnxDetector
        from .adapters.photo import PhotoCamera

        if args.photo is None:
            print("--camera photo needs --photo FILE")
            return 2
        camera = PhotoCamera(OnnxDetector.open(package.onnx_path, package.labels), args.photo)
    else:
        camera = FakeCamera(package.labels)

    listener: Listener | None = None
    if args.vosk:
        from .adapters.vosk_listener import VoskListener

        listener = VoskListener(args.vosk)

    personal = PersonalItems.load(package.personal_path, ColorHistogramEmbedder(), _item_finder(package))
    runtime = Runtime(package, camera, speaker, listener, home, personal=personal)
    runtime.start()
    run_keyboard(runtime.gesture, lambda: runtime.stopped)
    return 0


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
