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
class StrangersList:
    """Pictures of other people's things of the same kinds, and the two limits for comparing with them."""

    path: Path
    threshold: float
    sure_threshold: float


@dataclass(frozen=True)
class OwnThingsModel:
    """The model that tells the own thing from another one of its kind, and its own two limits."""

    path: Path
    input_size: int
    threshold: float
    sure_threshold: float
    #: None in packages made before the strangers, and when there are no pictures of these kinds.
    strangers: StrangersList | None = None


@dataclass(frozen=True)
class NamerModel:
    """The model that describes what the detector has found, so that it can be named."""

    path: Path
    input_size: int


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
    #: None in packages without own things and in those made before the model was added.
    own_things: OwnThingsModel | None = None
    #: None when the detector says itself what it sees.
    namer: NamerModel | None = None


def load_current(home: Path) -> Package:
    current = home / "current.json"
    if not current.exists():
        raise NoPackageError("No package installed yet: pair the device and run `sensepath-agent sync` (or `import` a zip).")
    pointer = json.loads(current.read_text(encoding="utf-8"))
    return _load(pointer["packageId"], Path(pointer.get("path") or home / "packages" / pointer["packageId"]))


def load_last_running(home: Path) -> Package:
    """The package that this program had loaded last (``running.json``); the agent never removes it."""
    running = home / "running.json"
    if not running.exists():
        raise NoPackageError("No package has run on this device yet.")
    package_id = json.loads(running.read_text(encoding="utf-8"))["packageId"]
    return _load(package_id, home / "packages" / package_id)


def _load(package_id: str, folder: Path) -> Package:
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    model = manifest.get("model", {})
    blob = folder / model["blob"] if model.get("blob") else None
    names = folder / "names.json"
    return Package(
        package_id=package_id,
        folder=folder,
        labels=tuple(json.loads((folder / "labels.json").read_text(encoding="utf-8"))),
        settings=Settings.from_json(json.loads((folder / "config.json").read_text(encoding="utf-8"))),
        model_version=int(model.get("version", 0)),
        config_version=int(manifest.get("configVersion", 0)),
        onnx_path=folder / "model" / "detector.onnx",
        blob_path=blob,
        personal_path=folder / manifest["personal"] if manifest.get("personal") else None,
        names=json.loads(names.read_text(encoding="utf-8")) if names.exists() else {},
        own_things=_own_things(folder, manifest),
        namer=_namer(folder, manifest),
    )


def _own_things(folder: Path, manifest: dict) -> OwnThingsModel | None:
    """The specialists' list may name tasks this program does not know yet; they are passed over."""
    for entry in manifest.get("specialists", []):
        if entry.get("task") == "own-things":
            strangers = entry.get("strangers")
            return OwnThingsModel(
                folder / entry["model"],
                int(entry["inputSize"]),
                float(entry["threshold"]),
                float(entry["sureThreshold"]),
                StrangersList(folder / strangers["list"], float(strangers["threshold"]), float(strangers["sureThreshold"]))
                if strangers
                else None,
            )
    return None


def _namer(folder: Path, manifest: dict) -> NamerModel | None:
    for entry in manifest.get("specialists", []):
        if entry.get("task") == "name":
            return NamerModel(folder / entry["model"], int(entry["inputSize"]))
    return None
