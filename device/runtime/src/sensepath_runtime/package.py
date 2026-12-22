"""Reads the package the agent installed (``~/.sensepath/current.json``)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path


class NoPackageError(Exception):
    pass


@dataclass(frozen=True)
class Settings:
    language: str
    voice: str
    speech_rate: float
    volume: int
    uncertainty: str
    threshold: float
    direction: str
    active_classes: tuple[str, ...]
    #: Joystick gesture -> action (the website stores action -> gesture).
    gesture_actions: dict[str, str]

    @classmethod
    def from_json(cls, data: dict) -> Settings:
        return cls(
            language=data.get("language", "uk"),
            voice=data.get("voice", "uk_UA-ukrainian_tts-medium"),
            speech_rate=float(data.get("speechRate", 1.0)),
            volume=int(data.get("volume", 80)),
            uncertainty=data.get("uncertainty", "words"),
            threshold=float(data.get("confidenceThreshold", 0.5)),
            direction=data.get("direction", "sides"),
            active_classes=tuple(data.get("activeClasses", [])),
            gesture_actions={gesture: action for action, gesture in data.get("joystick", {}).items()},
        )


@dataclass(frozen=True)
class Package:
    package_id: str
    folder: Path
    labels: tuple[str, ...]
    settings: Settings
    model_version: int
    config_version: int
    onnx_path: Path
    blob_path: Path | None
    #: personal.json with the user's own items, or None when the package has none.
    personal_path: Path | None = None
    #: Class key -> what its owner called it; empty in packages made before names were added.
    names: dict[str, str] = field(default_factory=dict)


def load_current(home: Path) -> Package:
    current = home / "current.json"
    if not current.exists():
        raise NoPackageError("No package installed yet: pair the device and run `sensepath-agent sync` (or `import` a zip).")
    pointer = json.loads(current.read_text(encoding="utf-8"))
    folder = Path(pointer.get("path") or home / "packages" / pointer["packageId"])
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    model = manifest.get("model", {})
    blob = folder / model["blob"] if model.get("blob") else None
    names = folder / "names.json"
    return Package(
        package_id=pointer["packageId"],
        folder=folder,
        labels=tuple(json.loads((folder / "labels.json").read_text(encoding="utf-8"))),
        settings=Settings.from_json(json.loads((folder / "config.json").read_text(encoding="utf-8"))),
        model_version=int(model.get("version", 0)),
        config_version=int(manifest.get("configVersion", 0)),
        onnx_path=folder / "model" / "detector.onnx",
        blob_path=blob,
        personal_path=folder / manifest["personal"] if manifest.get("personal") else None,
        names=json.loads(names.read_text(encoding="utf-8")) if names.exists() else {},
    )
