import json
from types import SimpleNamespace

import pytest
from test_runtime import FakeListener, FakeSpeaker, make

from sensepath_runtime.connection import SILENT_SECONDS, SLOW_SECONDS, Connection
from sensepath_runtime.first_start import FirstStart


class Clock:
    now = 0.0

    def __call__(self) -> float:
        return self.now


def request(home) -> dict:
    return json.loads((home / "connect-request.json").read_text(encoding="utf-8"))


def answer(home, state, name="", request_id=None) -> None:
    note = {"id": request_id or request(home)["id"], "state": state, "name": name}
    (home / "connection.json").write_text(json.dumps(note), encoding="utf-8")


def test_each_answer_is_news_once(tmp_path):
    connection = Connection(tmp_path)
    assert connection.news() is None
    connection.ask()
    assert connection.news() is None

    answer(tmp_path, "visible", "SensePath")
    assert connection.news() == ("visible", "SensePath")
    assert connection.news() is None
    answer(tmp_path, "paired")
    assert connection.news() == ("connected", "")
    assert connection.news() is None


def test_an_answer_to_an_earlier_press_is_not_news(tmp_path):
    connection = Connection(tmp_path)
    connection.ask()
    answer(tmp_path, "expired")
    connection.ask()
    assert connection.news() is None


def test_a_person_is_not_left_in_silence_when_the_agent_does_not_answer(tmp_path):
    clock = Clock()
    connection = Connection(tmp_path, clock)
    connection.ask()

    clock.now = SLOW_SECONDS + 1
    assert connection.news() == ("stillConnecting", "")
    assert connection.news() is None
    clock.now = SILENT_SECONDS + 1
    assert connection.news() == ("agentSilent", "")
    assert connection.news() is None


def test_a_half_written_answer_is_read_the_next_time(tmp_path):
    connection = Connection(tmp_path)
    connection.ask()
    (tmp_path / "connection.json").write_text("{", encoding="utf-8")
    assert connection.news() is None


@pytest.mark.parametrize("how", ["joystick", "voice"])
def test_a_device_with_a_package_is_connected_from_its_menu_or_by_voice(tmp_path, how):
    runtime, _, speaker = make(tmp_path, FakeListener("під'єднати пристрій"))
    if how == "joystick":
        runtime.gesture("up")
        assert speaker.said[-1] == "Під’єднання до сайту."
        runtime.gesture("center")
    else:
        runtime.gesture("hold-center")
    assert speaker.said[-1] == "Під’єднуюся, зачекайте."
    answer(tmp_path, "visible", "SensePath")

    speaker.is_speaking = True
    runtime.tick()
    assert speaker.said[-1] == "Під’єднуюся, зачекайте."
    speaker.is_speaking = False
    runtime.tick()
    assert "виберіть «SensePath»." in speaker.said[-1]
    answer(tmp_path, "paired")
    runtime.tick()
    assert speaker.said[-1] == "Під’єднано до сайту."


def test_a_full_disk_is_said(tmp_path, monkeypatch):
    runtime, _, speaker = make(tmp_path)

    def full(*_):
        raise OSError("No space left on device")

    monkeypatch.setattr(Connection, "ask", full)
    runtime.action("connect")
    assert speaker.said[-1].startswith("Не можу під’єднатися")


def first_start(home, clock=None):
    speaker = FakeSpeaker()
    device = FirstStart(speaker, Connection(home), lambda: "", lambda: None, lambda _: None, clock or Clock())
    device.start()
    return device, speaker


def test_a_refusal_of_the_website_is_not_blamed_on_the_internet(tmp_path):
    runtime, _, speaker = make(tmp_path)
    runtime.action("connect")
    answer(tmp_path, "refused")
    runtime.tick()
    assert speaker.said[-1].startswith("Сайт не зміг під’єднати пристрій.")


def test_after_a_package_that_does_not_start_the_next_one_is_tried(tmp_path):
    (tmp_path / "device.json").write_text(json.dumps({"deviceId": "d", "ownerId": "o"}), encoding="utf-8")
    installed, opened, begun = "bad", [], []
    speaker = FakeSpeaker()

    def open_runtime():
        opened.append(installed)
        return SimpleNamespace(stopped=False) if installed == "good" else None

    device = FirstStart(speaker, Connection(tmp_path), lambda: installed, open_runtime, begun.append)
    for _ in range(3):
        device.tick()
    assert opened == ["bad"]
    assert not device.stopped
    assert speaker.said[-1].startswith("Ця конфігурація не запускається.")
    device.gesture("down")
    assert speaker.said[-1].startswith("Ця конфігурація не запускається.")

    installed = "good"
    device.tick()
    assert begun == [device.runtime]


def test_a_new_device_tells_what_to_press_whatever_is_pressed(tmp_path):
    device, speaker = first_start(tmp_path)
    device.gesture("down")
    assert speaker.said == ["Пристрій ще не під’єднано до сайту. Щоб під’єднати, натисніть центральну кнопку."] * 2
    assert not (tmp_path / "connect-request.json").exists()


def test_a_paired_device_without_a_package_asks_for_one(tmp_path):
    (tmp_path / "device.json").write_text(json.dumps({"deviceId": "d", "ownerId": "o"}), encoding="utf-8")
    _, speaker = first_start(tmp_path)
    assert "ще немає конфігурації" in speaker.said[0]


def test_a_new_device_repeats_stops_and_turns_off_after_the_second_press(tmp_path):
    clock = Clock()
    device, speaker = first_start(tmp_path, clock)
    device.gesture("hold-right")
    assert speaker.said[1] == speaker.said[0]
    device.gesture("hold-left")
    assert speaker.stopped == 1

    device.gesture("long-center")
    clock.now = 11
    device.gesture("long-center")
    assert not device.stopped
    device.gesture("long-center")
    assert device.stopped
    assert speaker.said[-1] == "Вимикаюсь."
