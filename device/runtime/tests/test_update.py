import dataclasses

import pytest
from helpers import SETTINGS, install_package
from test_runtime import FakeCamera, FakeSpeaker

from sensepath_runtime.package import load_current
from sensepath_runtime.personal import PersonalItems
from sensepath_runtime.ports import Detection
from sensepath_runtime.runtime import Parts, Runtime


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

    def open(self, package) -> Parts:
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


@pytest.fixture
def device(tmp_path) -> Device:
    install_package(tmp_path, "p1")
    return Device(tmp_path)


def test_a_new_package_is_taken_without_a_restart(device):
    runtime = device.start()
    install_package(device.home, "p2", labels=("cup",))

    runtime.gesture("center")
    assert device.speaker.said[-2:] == ["Встановлюю оновлення, зачекайте.", "Оновлення встановлено. Повторіть команду."]
    runtime.gesture("center")
    assert device.speaker.said[-1] == "Чашка прямо."
    assert runtime.package.package_id == "p2"
    assert len(device.cameras) == 1


def test_new_settings_come_with_the_package(device):
    runtime = device.start()
    install_package(device.home, "p2", settings={**SETTINGS, "volume": 40})

    runtime.gesture("center")

    assert device.speaker.volume == 40


def test_a_package_that_does_not_start_is_refused_once_and_the_old_one_keeps_working(device):
    runtime = device.start()
    device.broken.add("p2")
    install_package(device.home, "p2", labels=("cup",))

    runtime.gesture("center")
    assert device.speaker.said[-1] == "Оновлення не запустилося. Працюю з попереднім."
    runtime.gesture("center")
    assert device.speaker.said[-1] == "Ключі прямо."
    assert device.opened == ["p1", "p2", "p1"]


@pytest.mark.parametrize("gesture", ["long-center", "hold-left", "hold-up"])
def test_stop_volume_and_power_off_never_wait_for_an_update(device, gesture):
    runtime = device.start()
    install_package(device.home, "p2")

    runtime.gesture(gesture)

    assert runtime.package.package_id == "p1"
    assert runtime.stopped == (gesture == "long-center")


def test_a_damaged_new_package_does_not_stop_the_device(device):
    runtime = device.start()
    folder = install_package(device.home, "p2")
    (folder / "config.json").write_text("{", encoding="utf-8")

    runtime.gesture("center")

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

    runtime.gesture("center")

    assert old.said[-1] == "Встановлюю оновлення, зачекайте."
    assert old.stopped
    assert device.speaker.said == ["Оновлення встановлено. Повторіть команду."]


def test_when_the_old_package_does_not_start_either_the_person_is_told(device):
    runtime = device.start()
    device.broken = {"p1", "p2"}
    install_package(device.home, "p2")

    runtime.gesture("center")

    assert device.speaker.said[-1] == "Оновлення не запустилося, і попереднє теж. Увімкніть пристрій ще раз."
    assert runtime.stopped
