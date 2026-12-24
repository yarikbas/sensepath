"""Offline speech recognition with Vosk (decision 11.7: voice commands on the device work offline)."""

from __future__ import annotations

import json
import logging
import queue
from collections.abc import Iterable, Iterator
from pathlib import Path

from ..ports import MicrophoneUnavailableError
from .vosk_words import ClosedList

SAMPLE_RATE = 16000
BLOCK = 4000
#: Recording does not wait longer for a microphone that gives nothing.
BLOCK_TIMEOUT_SECONDS = 2.0

log = logging.getLogger(__name__)


class VoskListener:  # pragma: no cover - needs a microphone and a Vosk model
    def __init__(self, model_dir: Path, seconds: float = 4.0) -> None:
        import vosk

        self._folder = model_dir
        self._model = vosk.Model(str(model_dir))
        self._seconds = seconds
        self._expected: tuple[str, ...] | None = None
        self._closed: ClosedList | None = None

    def listen_once(self, expected: tuple[str, ...]) -> str:
        return self.recognise(_record(self._seconds), expected)

    def recognise(self, sound: Iterable[bytes], expected: tuple[str, ...]) -> str:
        """``sound``: pieces of 16 kHz mono, 16 bits."""
        import vosk

        if expected != self._expected:  # a new package brings other things to ask for
            self._expected, self._closed = expected, ClosedList.of(self._folder, expected)
        only = [json.dumps(self._closed.phrases, ensure_ascii=False)] if self._closed else []
        recognizer = vosk.KaldiRecognizer(self._model, SAMPLE_RATE, *only)
        for chunk in sound:
            if recognizer.AcceptWaveform(chunk):
                break
        heard = json.loads(recognizer.FinalResult()).get("text", "")
        return self._closed.heard(heard) if self._closed else heard

    def hears(self) -> bool:
        try:
            return any(any(chunk) for chunk in _record(0.5))
        except MicrophoneUnavailableError:
            log.exception("the microphone does not work")
            return False


def _record(seconds: float) -> Iterator[bytes]:  # pragma: no cover - needs a microphone
    import sounddevice

    chunks: queue.Queue[bytes] = queue.Queue()
    try:
        with sounddevice.RawInputStream(
            samplerate=SAMPLE_RATE,
            blocksize=BLOCK,
            dtype="int16",
            channels=1,
            callback=lambda data, *_: chunks.put(bytes(data)),
        ):
            for _ in range(int(seconds * SAMPLE_RATE / BLOCK)):
                yield chunks.get(timeout=BLOCK_TIMEOUT_SECONDS)
    except (queue.Empty, sounddevice.PortAudioError) as error:
        raise MicrophoneUnavailableError from error
