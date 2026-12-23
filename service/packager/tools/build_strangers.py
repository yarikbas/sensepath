"""Cuts the "strangers" out of the starter dataset: other people's things that the device compares a found thing with.

    uv run --with pillow python tools/build_strangers.py ../catalog/starter src/sensepath_packager/models/strangers

Every picture is another photo, the biggest things first. The authors and licences go along, in ``strangers.json``.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from PIL import Image

PER_KIND = 12
#: The network takes 224 x 224, so more would only make the package bigger.
LONG_SIDE = 256
#: Smaller cuts show too little of the thing.
MIN_SIDE = 60


def main(starter: Path, out: Path) -> None:
    photos = json.loads((starter / "starter.json").read_text(encoding="utf-8"))["photos"]
    cuts: dict[str, list[tuple[int, dict, tuple[int, int, int, int]]]] = {}
    for photo in photos:
        with Image.open(starter / "photos" / photo["file"]) as image:
            width, height = image.size
        biggest: dict[str, tuple[int, tuple[int, int, int, int]]] = {}
        for box in photo["boxes"]:
            x0, y0 = int(box["x"] * width), int(box["y"] * height)
            x1, y1 = int((box["x"] + box["width"]) * width), int((box["y"] + box["height"]) * height)
            area = (x1 - x0) * (y1 - y0)
            if min(x1 - x0, y1 - y0) >= MIN_SIDE and area > biggest.get(box["label"], (0,))[0]:
                biggest[box["label"]] = (area, (x0, y0, x1, y1))
        for kind, (area, cut) in biggest.items():
            cuts.setdefault(kind, []).append((area, photo, cut))

    shutil.rmtree(out, ignore_errors=True)
    listed = []
    for kind, found in sorted(cuts.items()):
        found.sort(key=lambda entry: (-entry[0], entry[1]["file"]))
        for number, (_, photo, cut) in enumerate(found[:PER_KIND], start=1):
            name = f"{kind}/{number}.jpg"
            (out / kind).mkdir(parents=True, exist_ok=True)
            with Image.open(starter / "photos" / photo["file"]) as image:
                small = image.convert("RGB").crop(cut)
                small.thumbnail((LONG_SIDE, LONG_SIDE), Image.Resampling.LANCZOS)
                small.save(out / name, quality=88)
            credit = {key: photo[key] for key in ("author", "page", "license", "licenseUrl")}
            listed.append({"classKey": kind, "photo": name} | credit)
    text = json.dumps(listed, ensure_ascii=False, indent=1) + "\n"
    (out / "strangers.json").write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
