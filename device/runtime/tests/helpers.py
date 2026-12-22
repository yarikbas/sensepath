import json
from pathlib import Path

SETTINGS = {
    "language": "uk",
    "voice": "uk_UA-ukrainian_tts-medium",
    "speechRate": 1.0,
    "volume": 80,
    "uncertainty": "words",
    "confidenceThreshold": 0.5,
    "direction": "sides",
    "activeClasses": [],
    "joystick": {
        "previousMode": "up",
        "nextMode": "down",
        "scrollBack": "left",
        "scrollForward": "right",
        "confirm": "center",
        "volumeUp": "hold-up",
        "volumeDown": "hold-down",
        "cancel": "hold-left",
        "repeat": "hold-right",
        "pushToTalk": "hold-center",
        "status": "double-center",
        "powerOff": "long-center",
    },
}


def install_package(
    home: Path, package_id: str = "p1", labels=("keys", "uah-500"), settings: dict | None = None, names: dict | None = None
) -> Path:
    """Lays out ~/.sensepath the way the agent does."""
    folder = home / "packages" / package_id
    (folder / "model").mkdir(parents=True)
    (folder / "model" / "detector.onnx").write_bytes(b"onnx")
    (folder / "labels.json").write_text(json.dumps(list(labels)), encoding="utf-8")
    if names is not None:
        (folder / "names.json").write_text(json.dumps(names), encoding="utf-8")
    (folder / "config.json").write_text(json.dumps(settings or SETTINGS), encoding="utf-8")
    manifest = {"packageId": package_id, "model": {"version": 3, "blob": None}, "configVersion": 2}
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (home / "current.json").write_text(json.dumps({"packageId": package_id, "path": str(folder)}), encoding="utf-8")
    return folder
