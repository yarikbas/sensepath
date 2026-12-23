"""Offline speech with Piper (https://github.com/rhasspy/piper): the binary and voice files are
installed on the device, see the runtime README."""

from __future__ import annotations

import contextlib
import logging
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import uuid
import wave
from collections.abc import Callable
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)

DEFAULT_VOICE = "uk_UA-ukrainian_tts-medium"
#: One sentence takes well under a second; a hung Piper must not freeze the device.
PIPER_TIMEOUT_SECONDS = 20
#: A whole page takes longer.
LETTERS_PER_SECOND = 20


class NoVoiceError(Exception):
    """No usable voice file in the folder."""


def piper_command(piper: str, voice: Path, rate: float, output: Path) -> list[str]:
    # Piper's length_scale is the inverse of speed: 0.5 = twice as fast.
    return [piper, "--model", str(voice), "--length_scale", f"{1 / rate:g}", "--output_file", str(output)]


def find_voices(folder: Path, wanted: str) -> list[Path]:
    """The wanted voice, then the default one. The name comes from the website, so it may not be a path."""
    names = dict.fromkeys(name for name in (wanted, DEFAULT_VOICE) if re.fullmatch(r"\w[\w.-]*", name))
    voices = [path for name in names if (path := folder / f"{name}.onnx").is_file()]
    if not voices:
        raise NoVoiceError(f"No Piper voice in {folder}: put {DEFAULT_VOICE}.onnx and its .json there (see the README).")
    if voices[0].stem != wanted:
        log.warning("voice %r is not installed; using %s", wanted, voices[0].stem)
    return voices


def set_volume(path: Path, percent: int) -> None:
    """Scales the samples themselves: the Windows and ALSA players have no volume option."""
    with wave.open(str(path), "rb") as wav:
        params, frames = wav.getparams(), wav.readframes(wav.getnframes())
    samples = np.frombuffer(frames, dtype="<i2").astype(np.float32) * (percent / 100)
    with wave.open(str(path), "wb") as wav:
        wav.setparams(params)
        wav.writeframes(np.round(samples).astype("<i2").tobytes())


class PiperSpeaker:
    def __init__(self, voice: str, voices_dir: Path, speech_dir: Path, piper: str = "piper") -> None:
        self._voices = find_voices(voices_dir, voice)
        self._speech_dir = speech_dir
        speech_dir.mkdir(parents=True, exist_ok=True)
        self._piper = shutil.which(piper) or piper
        self._rate = 1.0
        self._volume = 80
        self._lock = threading.Lock()
        self._player: subprocess.Popen | None = None

    def configure(self, volume: int, rate: float) -> None:
        self._volume, self._rate = volume, rate

    def say(self, text: str) -> None:
        self.stop()
        self._remove_spoken()
        path = self._new_file()
        self._synthesise(text, path)
        self._start(path)

    def prepare(self, text: str) -> Callable[[], None]:
        # Kept in memory: several pages may be on their way, and an abandoned one must leave no file behind.
        with tempfile.TemporaryDirectory(dir=self._speech_dir) as folder:
            made = Path(folder) / "page.wav"
            self._synthesise(text, made)
            sound = made.read_bytes() if made.exists() else b""

        def play() -> None:
            self.stop()
            self._remove_spoken()
            path = self._new_file()
            path.write_bytes(sound)
            self._start(path)

        return play

    def _new_file(self) -> Path:
        # Not the time: the Windows clock gives two files in a row the same one.
        return self._speech_dir / f"{uuid.uuid4()}.wav"

    def _synthesise(self, text: str, path: Path) -> None:
        """Leaves no file when no voice can say it."""
        seconds = PIPER_TIMEOUT_SECONDS + len(text) / LETTERS_PER_SECOND
        for voice in self._voices:
            try:
                command = piper_command(self._piper, voice, self._rate, path)
                subprocess.run(command, input=text.encode("utf-8"), check=True, capture_output=True, timeout=seconds)
                with wave.open(str(path)):  # it may have written nothing and said that all is well
                    return
            except (OSError, EOFError, wave.Error, subprocess.SubprocessError) as error:
                log.error("cannot speak with %s: %s", voice.stem, error)
        path.unlink(missing_ok=True)

    def _start(self, path: Path) -> None:
        try:
            set_volume(path, self._volume)
            with self._lock:
                self._player = _play(path)
        except (OSError, EOFError, wave.Error) as error:
            log.error("cannot speak: %s", error)
            # A blind person must at least hear that the device is alive and something is wrong.
            print("\a", end="", flush=True)

    def stop(self) -> None:
        with self._lock:
            if self._player and self._player.poll() is None:
                self._player.terminate()
                with contextlib.suppress(subprocess.TimeoutExpired):
                    self._player.wait(timeout=1)
            self._player = None

    def speaking(self) -> bool:
        with self._lock:
            return self._player is not None and self._player.poll() is None

    def _remove_spoken(self) -> None:
        for old in self._speech_dir.glob("*.wav"):
            with contextlib.suppress(OSError):  # Windows may still hold the file; the next sentence removes it
                old.unlink()


def _play(path: Path) -> subprocess.Popen:  # pragma: no cover - needs a sound card
    if sys.platform == "win32":
        quoted = str(path).replace("'", "''")
        return subprocess.Popen(["powershell", "-NoProfile", "-Command", f"(New-Object Media.SoundPlayer '{quoted}').PlaySync()"])
    if shutil.which("ffplay"):
        return subprocess.Popen(["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", str(path)])
    return subprocess.Popen(["aplay", "-q", str(path)])


class PrintSpeaker:
    """Prints instead of speaking: for a laptop without Piper and for screen-reader users who prefer their own voice."""

    def configure(self, volume: int, rate: float) -> None:
        pass

    def say(self, text: str) -> None:
        print(f"🔊 {text}", flush=True)

    def prepare(self, text: str) -> Callable[[], None]:
        return lambda: self.say(text)

    def stop(self) -> None:
        pass

    def speaking(self) -> bool:
        return False
