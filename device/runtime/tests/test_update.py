import dataclasses
import json
import threading
import time

import pytest
from helpers import SETTINGS, install_package
from test_runtime import FakeCamera, FakeListener, FakeSpeaker

from sensepath_runtime.package import load_current
from sensepath_runtime.personal import PersonalItems
from sensepath_runtime.ports import Detection, PageText, Word
from sensepath_runtime.runtime import Parts, Readers, Runtime


class Camera(FakeCamera):
    def __init__(self, open_cameras: list, label: str) -> None:
        super().__init__()
        assert not open_cameras, "two programs cannot hold one OAK-D"
        self.seen = [Detection(label, 0.95, 0.5, None)]
        self._open = open_cameras
        open_cameras.append(self)

    def close(self) -> None:
        self._open.remove(self)


class Device:
    def __init__(self, home) -> None:
        self.home = home
        self.speaker = FakeSpeaker()
        self.cameras: list[Camera] = []
        self.broken: set[str] = set()
        self.opened: list[str] = []
        self.loaded = threading.Event()
        self.loaded.set()

    def open(self, package) -> Parts:
        self.loaded.wait(5)
        self.opened.append(package.package_id)
        if package.package_id in self.broken:
            raise RuntimeError("the model does not load")
        return Parts(Camera(self.cameras, package.labels[0]), self.speaker, PersonalItems.empty())

    def start(self) -> Runtime:
        package = load_current(self.home)
        parts = self.open(package)
        runtime = Runtime(
            package, parts.camera, parts.speaker, None, self.home, updates=(lambda: load_current(self.home), self.open)
        )
        runtime.start()
        runtime.gesture("down")
        return runtime


def update(runtime: Runtime) -> None:
    """Presses the centre and waits until the device has answered."""
    runtime.gesture("center")
    finish(runtime)


def finish(runtime: Runtime) -> None:
    deadline = time.monotonic() + 5
    while runtime.updating:
        assert time.monotonic() < deadline, "the update hangs"
        time.sleep(0.005)


@pytest.fixture
def device(tmp_path) -> Device:
    install_package(tmp_path, "p1")
    return Device(tmp_path)


def test_a_new_package_is_taken_without_a_restart(device):
    runtime = device.start()
    install_package(device.home, "p2", labels=("cup",))

    update(runtime)
    assert device.speaker.said[-2:] == ["Встановлюю оновлення, зачекайте.", "Оновлення встановлено. Повторіть команду."]
    runtime.gesture("center")
    assert device.speaker.said[-1] == "Чашка прямо."
    assert runtime.package.package_id == "p2"
    assert len(device.cameras) == 1


def test_new_settings_come_with_the_package(device):
    runtime = device.start()
    install_package(device.home, "p2", settings={**SETTINGS, "volume": 40})

    update(runtime)

    assert device.speaker.volume == 40


def test_a_package_that_does_not_start_is_refused_once_and_the_old_one_keeps_working(device):
    runtime = device.start()
    device.broken.add("p2")
    install_package(device.home, "p2", labels=("cup",))

    update(runtime)
    assert device.speaker.said[-1] == "Не вдалося запустити оновлення. Працюю з попередньою версією."
    runtime.gesture("center")
    assert device.speaker.said[-1] == "Ключі прямо."
    assert device.opened == ["p1", "p2", "p1"]


@pytest.mark.parametrize("gesture", ["long-center", "hold-left", "hold-up"])
def test_stop_volume_and_power_off_never_wait_for_an_update(device, gesture):
    runtime = device.start()
    install_package(device.home, "p2")

    runtime.gesture(gesture)
    runtime.gesture(gesture)

    assert runtime.package.package_id == "p1"
    assert runtime.stopped == (gesture == "long-center")


def test_a_damaged_new_package_does_not_stop_the_device(device):
    runtime = device.start()
    folder = install_package(device.home, "p2")
    (folder / "config.json").write_text("{", encoding="utf-8")

    update(runtime)

    assert device.speaker.said[-1] == "Ключі прямо."


def test_the_same_package_is_not_opened_again(device):
    runtime = device.start()
    runtime.package = dataclasses.replace(runtime.package)
    runtime.gesture("center")
    assert device.opened == ["p1"]


def test_the_old_voice_stops_before_the_new_one_speaks(device):
    runtime = device.start()
    old, device.speaker = device.speaker, FakeSpeaker()
    install_package(device.home, "p2")

    update(runtime)

    assert old.said[-1] == "Встановлюю оновлення, зачекайте."
    assert old.stopped
    assert device.speaker.said == ["Оновлення встановлено. Повторіть команду."]


def test_when_the_old_package_does_not_start_either_the_person_is_told(device):
    runtime = device.start()
    device.broken = {"p1", "p2"}
    install_package(device.home, "p2")

    update(runtime)

    assert device.speaker.said[-1] == "Не вдалося запустити ні нову, ні попередню версію. Увімкніть пристрій ще раз."
    assert runtime.stopped


@pytest.mark.parametrize("gesture", ["long-center", "hold-left", "hold-up"])
def test_stop_volume_and_power_off_work_while_an_update_loads(device, gesture):
    runtime = device.start()
    device.loaded.clear()
    install_package(device.home, "p2")
    runtime.gesture("center")
    stopped, said = device.speaker.stopped, len(device.speaker.said)

    runtime.gesture(gesture)
    if gesture == "long-center":
        runtime.gesture(gesture)

    assert runtime.updating
    assert runtime.stopped == (gesture == "long-center")
    assert (device.speaker.stopped > stopped) == (gesture == "hold-left")
    assert (device.speaker.said[said:] == ["Гучність 90."]) == (gesture == "hold-up")
    device.loaded.set()
    finish(runtime)
    if runtime.stopped:
        assert device.speaker.said[-1] == "Вимикаюсь."
        assert not device.cameras


def test_other_presses_are_told_to_wait(device):
    runtime = device.start()
    device.loaded.clear()
    install_package(device.home, "p2")

    runtime.gesture("center")
    runtime.gesture("down")

    assert device.speaker.said[-2:] == ["Встановлюю оновлення, зачекайте."] * 2
    device.loaded.set()
    finish(runtime)
    assert device.opened == ["p1", "p2"]


def test_the_volume_set_by_hand_stays_until_the_website_changes_it(device):
    runtime = device.start()
    runtime.gesture("hold-up")
    install_package(device.home, "p2")
    update(runtime)
    assert device.speaker.volume == 90

    install_package(device.home, "p3", settings={**SETTINGS, "volume": 40})
    update(runtime)
    assert device.speaker.volume == 40


def test_an_update_is_over_only_when_the_new_package_has_answered(device):
    runtime = device.start()
    install_package(device.home, "p2")
    during = []
    runtime._tell_agent = lambda: during.append(runtime.updating)

    update(runtime)

    assert during == [True]
    assert not runtime.updating


def test_the_agent_can_see_which_package_is_in_use(device):
    def in_use() -> str:
        return json.loads((device.home / "running.json").read_text(encoding="utf-8"))["packageId"]

    runtime = device.start()
    assert in_use() == "p1"

    device.broken.add("p2")
    install_package(device.home, "p2")
    update(runtime)
    assert in_use() == "p1"

    install_package(device.home, "p3")
    update(runtime)
    assert in_use() == "p3"


def test_the_agent_can_see_which_package_did_not_start(device):
    def note() -> dict:
        return json.loads((device.home / "running.json").read_text(encoding="utf-8"))

    runtime = device.start()
    device.broken.add("p2")
    install_package(device.home, "p2")
    update(runtime)

    assert note() == {"packageId": "p1", "refused": "p2"}


def test_the_agent_never_sees_half_a_note(device, monkeypatch):
    runtime = device.start()
    note = device.home / "running.json"

    def power_cut(source, target):
        raise OSError("no power")

    monkeypatch.setattr("os.replace", power_cut)
    install_package(device.home, "p2")
    update(runtime)

    assert json.loads(note.read_text(encoding="utf-8")) == {"packageId": "p1"}
    assert runtime.package.package_id == "p2"


def test_a_page_read_before_an_update_is_not_heard_during_it(device):
    reads = threading.Event()

    def reader(_picture) -> PageText:
        reads.wait(5)
        return PageText(((Word("Молоко", 0.9),),))

    parts = device.open(load_current(device.home))
    parts.camera.picture = lambda: None
    updates = (lambda: load_current(device.home), device.open)
    heard = FakeListener("прочитай")
    runtime = Runtime(
        load_current(device.home), parts.camera, parts.speaker, heard, device.home, readers=Readers(reader), updates=updates
    )
    runtime.start()
    runtime.gesture("hold-center")
    assert device.speaker.said[-1] == "Читаю."
    install_package(device.home, "p2")
    device.loaded.clear()
    runtime.gesture("center")
    reads.set()
    for thread in threading.enumerate():
        if thread.name == "study":
            thread.join(5)
    assert device.speaker.said[-1] == "Встановлюю оновлення, зачекайте."
    device.loaded.set()
    finish(runtime)
