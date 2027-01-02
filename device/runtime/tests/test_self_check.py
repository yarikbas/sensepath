"""UC-01: after it is turned on the device says whether it is ready, ready with limits or not ready."""

import pytest
from helpers import install_package
from test_runtime import FakeCamera, FakeListener, FakeSpeaker

from sensepath_runtime.package import load_current
from sensepath_runtime.runtime import Runtime

READY = "Готово. Режим: пошук речей."
NO_MICROPHONE = "Мікрофон не працює, тому голосові команди недоступні. Режим: пошук речей."
BROKEN_CAMERA = "Не готово. Камера не працює. Перевірте кабель і перезапустіть пристрій."


@pytest.fixture
def device(tmp_path):
    install_package(tmp_path)
    (tmp_path / "runtime.json").write_text('{"disclaimerHeard": true}', encoding="utf-8")
    listener = FakeListener("перевір пристрій")
    return Runtime(load_current(tmp_path), FakeCamera(), FakeSpeaker(), listener, tmp_path)


def said(device: Runtime) -> list[str]:
    return device._speaker.said


def test_ready(device):
    device.start()
    device.tick()
    assert said(device) == [READY]


def test_waits_for_the_camera_that_is_still_starting(device):
    device._camera.problem = "cameraStarting"
    device.start()
    device.tick()
    assert said(device) == ["Вмикаюся, зачекайте."]

    device._camera.problem = None
    device._speaker.is_speaking = True
    device.tick()
    assert len(said(device)) == 1
    device._speaker.is_speaking = False
    device.tick()
    device.tick()
    assert said(device)[1:] == [READY]


def test_a_camera_that_has_not_started_in_time(device):
    device._camera.problem = "cameraStarting"
    device.start()
    device._camera.problem = "cameraLost"
    device.tick()
    device.tick()
    assert said(device)[1:] == [BROKEN_CAMERA]


def test_works_without_a_microphone_and_says_so(device):
    device._listener.works = False
    device.start()
    assert said(device) == [NO_MICROPHONE]

    device.gesture("hold-center")
    assert said(device)[-1] == "Немає звуку з мікрофона. Перевірте, чи його під’єднано."


def test_is_checked_again_when_asked(device):
    device.gesture("hold-center")
    assert said(device) == ["Камера працює. Мікрофон працює. Модель версії 3, видів речей: 2."]
    device._camera.problem = "cameraLost"
    device.gesture("hold-center")
    assert said(device)[-1].startswith("Камера не працює.")
