"""Makes ``models/banknotes.npz`` from scans of banknotes.

    uv run python tools/build_banknotes.py FOLDER

FOLDER has ``scans/<value>_<front|back>_<series>_<id>.jpg`` and ``sources.json`` with ``file``, ``licence_group``, ``page``,
``author`` and ``licence`` of each. Only scans that are free of conditions ("open") are taken, one for every side and
series; where each came from is written to ``models/banknotes-sources.json``.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

from sensepath_runtime.adapters.banknotes import REFERENCES, SCALE, describe, detector
from sensepath_runtime.personal import read_image

WIDTH = 640
#: Notes that shops take are worth more of the file.
DETAILS = 1500
DETAILS_NOT_ACCEPTED = 600
#: Paper notes of 1, 2, 5 and 10 hryvnias and all series before 2003 are no longer accepted (National Bank, March 2026).
LEAST_ACCEPTED = 20
NOT_ACCEPTED = ("1992", "1994-2001")


def main(folder: Path) -> None:
    import cv2

    sources = {source["file"]: source for source in json.loads((folder / "sources.json").read_text(encoding="utf-8"))}
    notes: dict[tuple[str, str, str], str] = {}
    for path in sorted(folder.glob("scans/*.jpg")):
        name = f"scans/{path.name}"
        if sources[name]["licence_group"] == "open":
            value, side, series, _ = path.stem.split("_")
            notes.setdefault((value, side, series), name)

    details = {True: detector(DETAILS), False: detector(DETAILS_NOT_ACCEPTED)}
    parts: dict[str, list] = {name: [] for name in ("values", "accepted", "sizes", "owners", "points", "descriptors")}
    for owner, ((value, _, series), name) in enumerate(notes.items()):
        accepted = int(value) >= LEAST_ACCEPTED and series not in NOT_ACCEPTED
        scan = read_image(folder / name)
        size = (WIDTH, round(WIDTH * scan.shape[0] / scan.shape[1]))
        points, descriptors = describe(cv2.resize(scan, size, interpolation=cv2.INTER_AREA), details[accepted])
        parts["values"].append(int(value))
        parts["accepted"].append(accepted)
        parts["sizes"].append(size)
        parts["owners"].append(np.full(len(points), owner, np.uint8))
        parts["points"].append(points.astype(np.float16))
        parts["descriptors"].append((descriptors * SCALE).clip(0, 255).astype(np.uint8))
    whole = {
        name: np.concatenate(part) if name in ("owners", "points", "descriptors") else np.array(part)
        for name, part in parts.items()
    }
    np.savez_compressed(REFERENCES, **whole)
    taken = [{key: sources[name][key] for key in ("file", "page", "author", "licence")} for name in notes.values()]
    text = json.dumps(taken, ensure_ascii=False, indent=1)
    REFERENCES.with_name("banknotes-sources.json").write_text(text + "\n", encoding="utf-8")
    print(f"{len(notes)} sides, {len(whole['owners'])} details, {REFERENCES.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
