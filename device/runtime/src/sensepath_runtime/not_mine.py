"""The things that the person said were not theirs, by own item: small pictures in the device's own folder.

They never leave the device. A later package brings the same items, so they stay valid after an update.
"""

from __future__ import annotations

import logging
from pathlib import Path

import numpy as np
from PIL import Image

log = logging.getLogger(__name__)

#: So many of an item; each costs time at every comparison.
KEPT = 10


class NotMine:
    def __init__(self, folder: Path) -> None:
        self._folder = folder

    def of(self, item_id: str) -> list[np.ndarray]:
        """The oldest first."""
        pictures = []
        for file in self._files(item_id):
            try:
                with Image.open(file) as picture:
                    pictures.append(np.asarray(picture.convert("RGB")))
            except OSError:  # the battery ran out while it was written
                log.warning("cannot read %s", file)
        return pictures

    def add(self, item_id: str, crop: np.ndarray) -> Path | None:
        """The file to take it back by; None when it could not be kept."""
        files = self._files(item_id)
        file = self._folder / item_id / f"{int(files[-1].stem) + 1 if files else 1:06}.png"
        try:
            file.parent.mkdir(parents=True, exist_ok=True)
            Image.fromarray(np.asarray(crop, dtype=np.uint8)).save(file)
            for old in [*files, file][:-KEPT]:
                old.unlink()
        except OSError:  # no room left: it holds until the device is turned off
            log.warning("cannot keep what is not the person's", exc_info=True)
            return None
        return file

    def _files(self, item_id: str) -> list[Path]:
        return sorted((self._folder / item_id).glob("*.png"))
