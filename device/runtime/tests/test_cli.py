import json
import time

import pytest
from helpers import install_package

from sensepath_runtime import cli

#: Between presses: until the update is over.
WAIT = object()


@pytest.fixture
def press(monkeypatch):
    """Lets a test act between the presses: callables run, words are gestures."""

    def script(*steps):
        def keyboard(on_gesture, should_stop):
            for step in steps:
                if step is WAIT:
                    while on_gesture.__self__.updating:
                        time.sleep(0.005)
                    continue
                step() if callable(step) else on_gesture(step)
                if should_stop():
                    return

        monkeypatch.setattr(cli, "run_keyboard", keyboard)

    return script


def test_a_package_installed_while_the_program_runs_is_used(tmp_path, press, capsys):
    install_package(tmp_path, "p1", labels=("keys",))
    press("center", lambda: install_package(tmp_path, "p2", labels=("cup",)), "center", WAIT, "center")

    assert cli.main(["--home", str(tmp_path)]) == 0

    said = capsys.readouterr().out
    assert "Ключі ліворуч" in said
    assert said.index("Оновлення встановлено") < said.index("Чашка ліворуч")


def test_a_new_package_the_camera_cannot_run_is_refused(tmp_path, press, capsys, monkeypatch):
    folder = install_package(tmp_path, "p1", labels=("keys",))
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    manifest["model"]["blob"] = "model/detector.blob"
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    monkeypatch.setattr(cli, "_oak", lambda package: cli.FakeCamera(package.labels))
    press("center", lambda: install_package(tmp_path, "p2", labels=("cup",)), "center", WAIT, "center")

    assert cli.main(["--home", str(tmp_path), "--camera", "oak"]) == 0

    said = capsys.readouterr().out
    assert "Оновлення не запустилося" in said
    assert "Чашка" not in said
    assert said.count("Ключі ліворуч") == 2


@pytest.mark.parametrize(
    ("arguments", "reason"),
    [
        (["--camera", "oak"], "no OAK blob"),
        (["--camera", "photo"], "needs --photo"),
        (["--speech", "piper", "--voices", "nowhere"], "No Piper voice"),
    ],
)
def test_what_cannot_start_says_why(tmp_path, capsys, arguments, reason):
    install_package(tmp_path)

    assert cli.main(["--home", str(tmp_path), *arguments]) == 2
    assert reason in capsys.readouterr().out
