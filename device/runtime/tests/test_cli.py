import json
import time

import pytest
from helpers import SETTINGS, install_package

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
    install_package(tmp_path, "p1", labels=("keys",))

    def oak(package, places):
        if package.package_id == "p2":
            raise cli.NoCameraError
        return cli.FakeCamera(package.labels)

    monkeypatch.setattr(cli, "_oak", oak)
    press("center", lambda: install_package(tmp_path, "p2", labels=("cup",)), "center", WAIT, "center")

    assert cli.main(["--home", str(tmp_path), "--camera", "oak"]) == 0

    said = capsys.readouterr().out
    assert "Не вдалося запустити оновлення" in said
    assert "Чашка" not in said
    assert said.count("Ключі ліворуч") == 2


@pytest.mark.parametrize(
    ("arguments", "reason"),
    [
        (["--camera", "photo"], "needs --photo"),
        (["--speech", "piper", "--voices", "nowhere"], "No Piper voice"),
    ],
)
def test_what_cannot_start_says_why(tmp_path, capsys, arguments, reason):
    install_package(tmp_path)

    assert cli.main(["--home", str(tmp_path), *arguments]) == 2
    assert reason in capsys.readouterr().out


def test_after_a_restart_a_package_that_does_not_start_is_left_for_the_one_that_ran(tmp_path, press, capsys, monkeypatch):
    install_package(tmp_path, "p1", labels=("keys",))
    press("center")
    assert cli.main(["--home", str(tmp_path)]) == 0
    install_package(tmp_path, "p2", labels=("cup",))
    works = cli._camera

    def camera(package, args, places):
        if package.package_id == "p2":
            raise RuntimeError("the camera cannot run this model")
        return works(package, args, places)

    monkeypatch.setattr(cli, "_camera", camera)
    press("center", WAIT, "center")

    assert cli.main(["--home", str(tmp_path)]) == 0

    said = capsys.readouterr().out
    assert "Не вдалося запустити оновлення. Працюю з попередньою версією. Готово." in said  # in one go
    assert said.count("Не вдалося запустити оновлення") == 1
    assert said.count("Ключі ліворуч") == 3
    assert "Чашка" not in said


@pytest.mark.parametrize("damaged", ["current.json", "packages/p2/labels.json", "packages/p2/manifest.json"])
def test_a_file_damaged_by_a_power_cut_does_not_leave_the_person_without_the_device(tmp_path, press, capsys, damaged):
    install_package(tmp_path, "p1", labels=("keys",))
    press("center")
    cli.main(["--home", str(tmp_path)])
    install_package(tmp_path, "p2", labels=("cup",))
    (tmp_path / damaged).write_text("", encoding="utf-8")

    assert cli.main(["--home", str(tmp_path)]) == 0

    assert capsys.readouterr().out.count("Ключі ліворуч") == 2


def test_when_the_only_package_is_damaged_the_reason_is_not_hidden(tmp_path):
    folder = install_package(tmp_path, "p1")
    (folder / "labels.json").write_text("", encoding="utf-8")

    with pytest.raises(ValueError):
        cli.main(["--home", str(tmp_path)])


def refuse(error: Exception):
    def camera(*_):
        raise error

    return camera


@pytest.mark.parametrize(
    ("error", "said"),
    [(cli.NoCameraError(), "Камера не вмикається"), (RuntimeError("what?"), "Програма не запускається")],
)
def test_a_person_hears_why_the_device_does_not_start(tmp_path, capsys, monkeypatch, error, said):
    install_package(tmp_path)
    monkeypatch.setattr(cli, "_camera", refuse(error))

    with pytest.raises(type(error)):
        cli.main(["--home", str(tmp_path)])

    assert f"Не готово. {said}" in capsys.readouterr().out


def test_a_new_device_connects_and_starts_when_its_package_comes(tmp_path, press, capsys, monkeypatch):
    monkeypatch.setattr("sensepath_runtime.first_start.TICK_SECONDS", 0.005)

    def heard(text):
        def wait():
            nonlocal said
            until = time.monotonic() + 5
            while text not in said and time.monotonic() < until:
                time.sleep(0.005)
                said += capsys.readouterr().out
            assert text in said

        return wait

    def agent(state, name=""):
        def answer():
            request = json.loads((tmp_path / "connect-request.json").read_text(encoding="utf-8"))
            note = {"id": request["id"], "state": state, "name": name}
            (tmp_path / "connection.json").write_text(json.dumps(note), encoding="utf-8")

        return answer

    said = ""
    press(
        heard("натисніть центральну кнопку"),
        "center",
        agent("visible", "SensePath 2"),
        heard("виберіть «SensePath 2»."),
        agent("paired"),
        heard("Під’єднано до сайту. На сайті відкрийте"),
        lambda: install_package(tmp_path, labels=("keys",)),
        heard("Готово. Режим: пошук речей."),
        "center",
        heard("Ключі ліворуч"),
    )

    assert cli.main(["--home", str(tmp_path)]) == 0


def test_a_first_package_that_does_not_start_says_why(tmp_path, press, capsys, monkeypatch):
    monkeypatch.setattr("sensepath_runtime.first_start.TICK_SECONDS", 0.005)
    monkeypatch.setattr(cli, "_camera", refuse(cli.NoCameraError()))
    press(lambda: install_package(tmp_path), lambda: time.sleep(0.3), "center")

    assert cli.main(["--home", str(tmp_path)]) == 2  # nobody is left to press anything

    said = capsys.readouterr().out
    assert said.count("Камера не вмикається") == 1
    assert "Завантажте іншу" in said


def test_without_a_package_and_without_anybody_to_press_the_button_the_program_ends(tmp_path, press):
    press()
    assert cli.main(["--home", str(tmp_path)]) == 2


def test_the_reason_is_never_silent(tmp_path, monkeypatch):
    install_package(tmp_path, settings={**SETTINGS, "volume": 0})
    volumes = []

    class Speaker(cli.PrintSpeaker):
        def configure(self, volume: int, rate: float) -> None:
            volumes.append(volume)

    monkeypatch.setattr(cli, "_speaker", lambda *_: Speaker())
    monkeypatch.setattr(cli, "_camera", refuse(cli.NoCameraError()))

    with pytest.raises(cli.NoCameraError):
        cli.main(["--home", str(tmp_path)])
    assert volumes == [20]


def test_waits_until_the_reason_is_heard(tmp_path, monkeypatch):
    class Speaker:
        left = 3

        def configure(self, *_): ...
        def say(self, text): ...

        def speaking(self) -> bool:
            self.left -= 1
            return self.left > 0

    install_package(tmp_path)
    speaker = Speaker()
    monkeypatch.setattr(cli, "_speaker", lambda *_: speaker)
    monkeypatch.setattr(cli, "_camera", refuse(cli.CannotStartError()))
    cli.main(["--home", str(tmp_path)])
    assert speaker.left == 0


def test_a_silent_reason_does_not_hide_the_error(tmp_path, monkeypatch):
    install_package(tmp_path)
    monkeypatch.setattr(cli, "_speaker", refuse(OSError("no sound card")))
    with pytest.raises(OSError, match="no sound card"):
        cli.main(["--home", str(tmp_path)])
