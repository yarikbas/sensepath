"""A camera that "sees" a fixed scene, so the whole runtime can be tried without an OAK-D."""

from __future__ import annotations

from ..ports import Detection


class FakeCamera:
    def __init__(self, labels: tuple[str, ...]) -> None:
        positions = (0.15, 0.5, 0.85)
        self._scene = [Detection(label, 0.9 - 0.15 * i, positions[i % 3], 1.0 + i) for i, label in enumerate(labels[:3])]

    def latest(self) -> list[Detection]:
        return list(self._scene)

    def close(self) -> None:
        pass
