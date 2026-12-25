"""Reads the text of a picture offline: a small network finds the lines, Tesseract reads them.

Tesseract alone looks for text on a clean scan and finds little on a photo of a jar or a door sign. The network
(``models/text-lines.onnx``, PaddleOCR's PP-OCRv6 detector) finds every line at any angle; each is cut out, straightened
and put under the others on a clean page. Measurements are in the README, "Reading text".
"""

from __future__ import annotations

import csv
import io
import os
import re
import shutil
import subprocess
from collections.abc import Callable, Sequence
from dataclasses import replace
from pathlib import Path

import numpy as np
from PIL import Image

from ..page_layout import cut_sides, reading_direction, rows_in_order, upright
from ..ports import PageText, Word

MODEL = Path(__file__).parent.parent / "models" / "text-lines.onnx"
#: Tesseract's own names of the languages it reads. Ukrainian must be installed, English is a help.
LANGUAGES = ("ukr", "eng")
#: The Windows installer does not put the program on the PATH.
WINDOWS = Path("C:/Program Files/Tesseract-OCR/tesseract.exe")
TESSERACT_SECONDS = 30

#: The network looks at the picture at this size: enough for the letters that Tesseract can still read.
_LONGEST_SIDE = 1280
_STEP = 32
_INK = 0.3
_LINE = 0.5
#: The network marks the middle of a line; the line itself is larger by this share of area to perimeter.
_GROW = 1.6
#: Lines lower than this many pixels cannot be read.
_LOWEST = 8

#: Letters of this height are what Tesseract was trained on.
_STRIP = 48
_MARGIN = 12
#: A page read this badly may be upside down.
_DOUBTFUL = 0.7

Run = Callable[[np.ndarray], np.ndarray]
Recognise = Callable[[np.ndarray], str]


class NoReaderError(Exception):
    """Something the reading needs is not installed; the text says what."""


class PageReader:
    def __init__(self, find: Run, recognise: Recognise) -> None:
        """``find``: the network. ``recognise``: a grey page with one line under the other -> Tesseract's table."""
        self._find = find
        self._recognise = recognise

    @classmethod
    def open(cls) -> PageReader:
        try:
            import cv2  # noqa: F401 - used further down
            import onnxruntime
        except ImportError as error:
            raise NoReaderError(f"{error.name} is not installed: uv sync --extra read") from error
        recognise = tesseract(_program(), _languages(_program()))
        session = onnxruntime.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
        name = session.get_inputs()[0].name
        return cls(lambda tensor: session.run(None, {name: tensor})[0], recognise)

    def __call__(self, picture: np.ndarray) -> PageText:
        lines = self._lines(picture)
        if not lines:
            return PageText(())
        direction = reading_direction(lines)
        page = self._read(picture, lines, direction)
        if _confidence(page.rows) < _DOUBTFUL:
            page = max(page, self._read(picture, lines, -direction), key=lambda read: _confidence(read.rows))
        height, width = picture.shape[:2]
        return replace(page, cut=cut_sides(lines, width, height))

    def _lines(self, picture: np.ndarray) -> list[np.ndarray]:
        """Corners of every line of text, in pixels of the picture."""
        import cv2

        height, width = picture.shape[:2]
        scale = min(1.0, _LONGEST_SIDE / max(height, width))
        size = tuple(max(_STEP, round(side * scale / _STEP) * _STEP) for side in (width, height))
        small = cv2.resize(picture, size, interpolation=cv2.INTER_AREA)
        # The network was trained on BGR, -1..1.
        tensor = (small[..., ::-1].astype(np.float32) / 127.5 - 1).transpose(2, 0, 1)[None]
        ink = self._find(tensor)[0, 0]
        mask = cv2.dilate((ink > _INK).astype(np.uint8), np.ones((2, 2), np.uint8))
        back = np.array([width / size[0], height / size[1]])
        found = []
        for contour in cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)[0]:
            centre, (w, h), angle = cv2.minAreaRect(contour)
            if min(w, h) < 3 or _mean_inside(ink, cv2.boxPoints((centre, (w, h), angle))) < _LINE:
                continue
            grow = 2 * _GROW * w * h / (2 * (w + h))
            corners = cv2.boxPoints((centre, (w + grow, h + grow), angle)) * back
            corners = np.clip(corners, 0, (width - 1, height - 1))
            if _shorter_side(corners) >= _LOWEST:
                found.append(corners)
        return found

    def _read(self, picture: np.ndarray, lines: Sequence[np.ndarray], direction: np.ndarray) -> PageText:
        lines = [upright(corners, direction) for corners in lines]
        order = rows_in_order(lines, direction)
        strips = [_strip(picture, lines[i]) for row in order for i in row]
        read = _by_strip(self._recognise(np.concatenate(_same_width(strips))), len(strips))
        words = iter(read)
        rows = (tuple(word for _ in row for word in next(words)) for row in order)
        return PageText(tuple(_with_percent(row) for row in rows if row), unread=sum(not strip for strip in read))


def tesseract(program: str, languages: str) -> Recognise:
    #: 6: one block of text. Its default would again look for columns and pictures.
    command = [program, "stdin", "stdout", "-l", languages, "--psm", "6", "--dpi", "300", "tsv"]

    def recognise(page: np.ndarray) -> str:
        png = io.BytesIO()
        Image.fromarray(page).save(png, "PNG", compress_level=1)
        # One thread: several wait for each other in a busy loop, and the camera's model already keeps the cores busy.
        env = os.environ | {"OMP_THREAD_LIMIT": "1"}
        sent = png.getvalue()
        done = subprocess.run(command, input=sent, env=env, capture_output=True, timeout=TESSERACT_SECONDS, check=True)
        return done.stdout.decode("utf-8")

    return recognise


def _program() -> str:
    found = shutil.which("tesseract") or (str(WINDOWS) if WINDOWS.exists() else None)
    if found is None:
        raise NoReaderError("Tesseract is not installed")
    return found


def _languages(program: str) -> str:
    done = subprocess.run([program, "--list-langs"], capture_output=True, text=True, timeout=TESSERACT_SECONDS)
    installed = done.stdout.split()
    if LANGUAGES[0] not in installed:
        raise NoReaderError("Tesseract has no Ukrainian: add ukr.traineddata")
    return "+".join(language for language in LANGUAGES if language in installed)


def _strip(picture: np.ndarray, corners: np.ndarray) -> np.ndarray:
    """One line, straightened, dark on light."""
    import cv2

    width = max(1.0, np.linalg.norm(corners[1] - corners[0]))
    height = max(1.0, np.linalg.norm(corners[3] - corners[0]))
    size = (max(1, round(width)), max(1, round(height)))
    flat = np.array([(0, 0), (size[0], 0), size, (0, size[1])], np.float32)
    turn = cv2.getPerspectiveTransform(corners.astype(np.float32), flat)
    grey = cv2.cvtColor(cv2.warpPerspective(picture, turn, size, flags=cv2.INTER_CUBIC), cv2.COLOR_RGB2GRAY)
    smoothly = cv2.INTER_AREA if height > _STRIP else cv2.INTER_CUBIC
    grey = cv2.resize(grey, (max(_STRIP // 2, round(_STRIP * width / height)), _STRIP), interpolation=smoothly)
    ground = np.median(np.concatenate([grey[0], grey[-1]]))
    if ground < (int(grey.min()) + int(grey.max())) / 2:
        grey, ground = 255 - grey, 255 - ground
    return np.pad(grey, _MARGIN, constant_values=int(ground))


def _same_width(strips: Sequence[np.ndarray]) -> list[np.ndarray]:
    width = max(strip.shape[1] for strip in strips)
    return [
        np.concatenate([strip, np.full((len(strip), width - strip.shape[1]), strip[0, 0], np.uint8)], axis=1) for strip in strips
    ]


def _by_strip(table: str, count: int) -> list[list[Word]]:
    strips: list[list[Word]] = [[] for _ in range(count)]
    for row in csv.DictReader(io.StringIO(table), delimiter="\t", quoting=csv.QUOTE_NONE):
        text = (row["text"] or "").strip()
        if text:
            middle = int(row["top"]) + int(row["height"]) // 2
            strips[min(count - 1, middle // (_STRIP + 2 * _MARGIN))].append(Word(text, max(0.0, float(row["conf"])) / 100))
    return strips


def _with_percent(row: Sequence[Word]) -> tuple[Word, ...]:
    """Tesseract often takes the sign after a number for "96": "2,5 96". Nobody writes that number there."""
    before = [None, *row]
    return tuple(
        Word("%", word.confidence) if word.text in ("96", "9%") and b and re.fullmatch(r"\d+[.,]\d+", b.text) else word
        for b, word in zip(before, row, strict=False)
    )


def _confidence(rows: Sequence[Sequence[Word]]) -> float:
    """Of an average letter; the longest words say the most about whether the page is upside down."""
    words = [word for row in rows for word in row]
    letters = sum(len(word.text) for word in words)
    return sum(word.confidence * len(word.text) for word in words) / letters if letters else 0.0


def _shorter_side(corners: np.ndarray) -> float:
    return min(np.linalg.norm(corners[1] - corners[0]), np.linalg.norm(corners[2] - corners[1]))


def _mean_inside(ink: np.ndarray, corners: np.ndarray) -> float:
    import cv2

    mask = np.zeros(ink.shape, np.uint8)
    cv2.fillPoly(mask, [corners.astype(np.int32)], 1)
    return cv2.mean(ink, mask)[0]
