"""A camera that "sees" a fixed scene, so the whole runtime can be tried without an OAK-D."""

from __future__ import annotations

import numpy as np

from ..ports import Banknote, Detection, PageText, Word

WIDTH, HEIGHT = 640, 480


class FakeCamera:
    def __init__(self, labels: tuple[str, ...]) -> None:
        positions = (0.15, 0.5, 0.85)
        self._scene = [Detection(label, 0.9 - 0.15 * i, positions[i % 3], 1.0 + i) for i, label in enumerate(labels[:3])]

    def latest(self) -> list[Detection]:
        return list(self._scene)

    def picture(self) -> np.ndarray:
        return np.zeros((HEIGHT, WIDTH, 3), np.uint8)

    def close(self) -> None:
        pass


def fake_reader(_picture: np.ndarray) -> PageText:
    rows = ("Молоко 2,5 %", "Вжити до 24.12.2026")
    return PageText(tuple(tuple(Word(word, 0.95) for word in row.split()) for row in rows))


def fake_money(_picture: np.ndarray) -> list[Banknote]:
    return [Banknote(200, 0.2), Banknote(50, 0.8)]
