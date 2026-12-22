"""``sensepath-runtime``: runs the installed package.

sensepath-runtime                       # fake camera, printed speech: try it anywhere
sensepath-runtime --camera oak --speech piper --voices ~/piper-voices --vosk ~/vosk-model-uk
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from .adapters.fake_camera import FakeCamera
from .adapters.keyboard import run_keyboard
from .adapters.piper import NoVoiceError, PiperSpeaker, PrintSpeaker
from .package import NoPackageError, load_current
from .personal import ColorHistogramEmbedder, PersonalItems
from .ports import Camera, Listener, Speaker
from .runtime import Runtime


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="sensepath-runtime", description="SensePath wearable runtime")
    parser.add_argument("--home", default=os.environ.get("SENSEPATH_HOME", str(Path.home() / ".sensepath")))
    parser.add_argument("--camera", choices=("fake", "oak", "webcam"), default="fake")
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
        from .adapters.webcam import WebcamCamera

        camera = WebcamCamera(package.onnx_path, package.labels)
    else:
        camera = FakeCamera(package.labels)

    listener: Listener | None = None
    if args.vosk:
        from .adapters.vosk_listener import VoskListener

        listener = VoskListener(args.vosk)

    personal = PersonalItems.load(package.personal_path, ColorHistogramEmbedder())
    runtime = Runtime(package, camera, speaker, listener, home, personal=personal)
    runtime.start()
    run_keyboard(runtime.gesture, lambda: runtime.stopped)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
