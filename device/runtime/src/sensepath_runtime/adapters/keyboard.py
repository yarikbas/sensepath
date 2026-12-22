"""Joystick emulation on a laptop keyboard (the real five-way joystick comes with the hardware).

| Key | Gesture |
| --- | --- |
| arrows | up / down / left / right |
| Shift + arrow | hold (≈1 s) in that direction |
| Enter | centre press |
| Shift + Enter | hold centre (push to talk) |
| Tab | double centre press |
| Esc | long centre press (power off) |
"""

from __future__ import annotations

import os
import sys
from collections.abc import Callable, Iterable, Iterator

ARROWS = ("up", "down", "left", "right")


def gesture_for_key(key: str, shift: bool) -> str | None:
    if key in ARROWS:
        return f"hold-{key}" if shift else key
    if key == "enter":
        return "hold-center" if shift else "center"
    if key == "tab":
        return "double-center"
    if key == "escape":
        return "long-center"
    return None


def read_keys() -> Iterator[tuple[str, bool]]:
    """Yields (key, shift) from the terminal until it closes."""
    if os.name == "nt":
        yield from _windows_keys()
    else:
        yield from _posix_keys()


GESTURES = (*ARROWS, *(f"hold-{a}" for a in ARROWS), "center", "hold-center", "double-center", "long-center")


def gestures_from_lines(lines: Iterable[str]) -> Iterator[str]:
    """Without a terminal (a script, a test run) every input line is a gesture name, e.g. ``hold-up``."""
    for line in lines:
        name = line.strip()
        if name in GESTURES:
            yield name


def run_keyboard(on_gesture: Callable[[str], None], should_stop: Callable[[], bool]) -> None:
    if not sys.stdin.isatty():
        gestures = gestures_from_lines(sys.stdin)
    else:
        gestures = (g for key, shift in read_keys() if (g := gesture_for_key(key, shift)))
    for gesture in gestures:
        on_gesture(gesture)
        if should_stop():
            return


def _windows_keys() -> Iterator[tuple[str, bool]]:  # pragma: no cover - needs a Windows console
    import ctypes
    import msvcrt

    def shift_down() -> bool:
        return bool(ctypes.windll.user32.GetKeyState(0x10) & 0x8000)

    special = {b"H": "up", b"P": "down", b"K": "left", b"M": "right"}
    while True:
        ch = msvcrt.getch()
        if ch in (b"\x00", b"\xe0"):
            name = special.get(msvcrt.getch())
            if name:
                yield name, shift_down()
        elif ch == b"\r":
            yield "enter", shift_down()
        elif ch == b"\t":
            yield "tab", False
        elif ch == b"\x1b":
            yield "escape", False


def _posix_keys() -> Iterator[tuple[str, bool]]:  # pragma: no cover - needs a terminal
    import termios
    import tty

    fd = sys.stdin.fileno()
    saved = termios.tcgetattr(fd)
    sequences = {
        "\x1b[A": ("up", False),
        "\x1b[B": ("down", False),
        "\x1b[D": ("left", False),
        "\x1b[C": ("right", False),
        "\x1b[1;2A": ("up", True),
        "\x1b[1;2B": ("down", True),
        "\x1b[1;2D": ("left", True),
        "\x1b[1;2C": ("right", True),
    }
    try:
        tty.setcbreak(fd)
        while True:
            ch = sys.stdin.read(1)
            if ch == "":
                return
            if ch == "\x1b":
                seq = ch + sys.stdin.read(2)
                if seq.endswith("1"):
                    seq += sys.stdin.read(3)
                if seq in sequences:
                    yield sequences[seq]
                elif seq == "\x1b\x1b\x1b":
                    yield "escape", False
            elif ch in ("\n", "\r"):
                yield "enter", False
            elif ch == "\t":
                yield "tab", False
            elif ch == "T":  # many terminals cannot send Shift+Enter; capital T stands for push-to-talk
                yield "enter", True
            elif ch == "q":
                yield "escape", False
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, saved)
