"""Offline speech recognition with Vosk (decision 11.7: voice commands on the device work offline)."""

from __future__ import annotations

import json
import queue
from pathlib import Path

SAMPLE_RATE = 16000


class VoskListener:  # pragma: no cover - needs a microphone and a Vosk model
    def __init__(self, model_dir: Path, seconds: float = 4.0) -> None:
        import vosk

        self._model = vosk.Model(str(model_dir))
        self._seconds = seconds

    def listen_once(self) -> str:
        import sounddevice
        import vosk

        recognizer = vosk.KaldiRecognizer(self._model, SAMPLE_RATE)
        chunks: queue.Queue[bytes] = queue.Queue()
        with sounddevice.RawInputStream(
            samplerate=SAMPLE_RATE, blocksize=4000, dtype="int16", channels=1, callback=lambda data, *_: chunks.put(bytes(data))
        ):
            for _ in range(int(self._seconds * SAMPLE_RATE / 4000)):
                if recognizer.AcceptWaveform(chunks.get()):
                    break
        return json.loads(recognizer.FinalResult()).get("text", "")
