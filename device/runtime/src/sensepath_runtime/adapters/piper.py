"""Offline speech with Piper (https://github.com/rhasspy/piper): the binary and voice files are
installed on the device, see the runtime README."""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path


def piper_command(piper: str, voices_dir: str, voice: str, rate: float) -> list[str]:
    # Piper's length_scale is the inverse of speed: 0.5 = twice as fast.
    return [piper, "--model", f"{voices_dir.rstrip('/')}/{voice}.onnx", "--length_scale", f"{1 / rate:g}", "--output_file"]


class PiperSpeaker:
    def __init__(self, voice: str, voices_dir: Path, piper: str = "piper") -> None:
        self._voice = voice
        self._voices_dir = voices_dir
        self._piper = shutil.which(piper) or piper
        self._rate = 1.0
        self._volume = 80
        self._lock = threading.Lock()
        self._player: subprocess.Popen | None = None

    def configure(self, volume: int, rate: float) -> None:
        self._volume, self._rate = volume, rate

    def say(self, text: str) -> None:  # pragma: no cover - needs Piper and a sound card
        self.stop()
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as wav:
            path = wav.name
        cmd = [*piper_command(self._piper, str(self._voices_dir), self._voice, self._rate), path]
        subprocess.run(cmd, input=text.encode("utf-8"), check=True, capture_output=True)
        with self._lock:
            self._player = subprocess.Popen(_play_command(path, self._volume))

    def stop(self) -> None:  # pragma: no cover
        with self._lock:
            if self._player and self._player.poll() is None:
                self._player.terminate()
            self._player = None


def _play_command(path: str, volume: int) -> list[str]:  # pragma: no cover
    if sys.platform == "win32":
        script = f"(New-Object Media.SoundPlayer '{path}').PlaySync()"
        return ["powershell", "-NoProfile", "-Command", script]
    if shutil.which("ffplay"):
        return ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", "-volume", str(volume), path]
    return ["aplay", "-q", path]


class PrintSpeaker:
    """Prints instead of speaking: for a laptop without Piper and for screen-reader users who prefer their own voice."""

    def configure(self, volume: int, rate: float) -> None:
        pass

    def say(self, text: str) -> None:
        print(f"🔊 {text}", flush=True)

    def stop(self) -> None:
        pass
