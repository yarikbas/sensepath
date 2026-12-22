from helpers import SETTINGS, install_package

from sensepath_runtime.package import load_current
from sensepath_runtime.ports import CameraUnavailableError, Detection
from sensepath_runtime.runtime import Runtime


class FakeCamera:
    def __init__(self) -> None:
        self.seen: list[Detection] = []
        self.problem: str | None = None

    def latest(self) -> list[Detection]:
        if self.problem:
            raise CameraUnavailableError(self.problem)
        return self.seen


class FakeSpeaker:
    def __init__(self) -> None:
        self.said: list[str] = []
        self.stopped = 0
        self.volume = None
        self.rate = None

    def say(self, text: str) -> None:
        self.said.append(text)

    def stop(self) -> None:
        self.stopped += 1

    def configure(self, volume: int, rate: float) -> None:
        self.volume, self.rate = volume, rate


class FakeListener:
    def __init__(self, heard: str) -> None:
        self.heard = heard

    def listen_once(self) -> str:
        return self.heard


def make(tmp_path, listener=None, settings=None):
    install_package(tmp_path, settings=settings)
    camera, speaker = FakeCamera(), FakeSpeaker()
    runtime = Runtime(load_current(tmp_path), camera, speaker, listener, tmp_path)
    return runtime, camera, speaker


def test_first_start_reads_the_disclaimer_once(tmp_path):
    runtime, _, speaker = make(tmp_path)

    runtime.start()
    first = list(speaker.said)
    speaker.said.clear()
    Runtime(runtime.package, FakeCamera(), speaker, None, tmp_path).start()

    assert "не є медичним виробом" in first[0]
    assert "не є медичним виробом" not in " ".join(speaker.said)
    assert speaker.said[-1] == "Готово. Режим: пошук речей."
    assert (speaker.volume, speaker.rate) == (80, 1.0)


def test_joystick_moves_between_modes_and_describes_around(tmp_path):
    runtime, camera, speaker = make(tmp_path)
    camera.seen = [Detection("keys", 0.95, 0.5, None)]

    runtime.gesture("down")
    assert speaker.said[-1] == "Що навколо."
    runtime.gesture("center")
    assert speaker.said[-1] == "Ключі прямо."
    runtime.gesture("up")
    runtime.gesture("up")
    assert speaker.said[-1] == "Налаштування."


def test_find_mode_scrolls_through_classes_and_looks_for_one(tmp_path):
    runtime, camera, speaker = make(tmp_path)
    camera.seen = [Detection("uah-500", 0.9, 0.9, None)]

    runtime.gesture("right")
    assert speaker.said[-1] == "500 гривень."
    runtime.gesture("center")
    assert speaker.said[-1] == "500 гривень праворуч."
    runtime.gesture("right")
    runtime.gesture("center")
    assert speaker.said[-1] == "Ключі не бачу."


def test_volume_repeat_cancel_status_and_power_off(tmp_path):
    runtime, _, speaker = make(tmp_path)

    runtime.gesture("hold-up")
    assert speaker.said[-1] == "Гучність 90."
    assert speaker.volume == 90
    runtime.gesture("hold-right")
    assert speaker.said[-1] == "Гучність 90."
    runtime.gesture("hold-left")
    assert speaker.stopped == 1
    runtime.gesture("double-center")
    assert speaker.said[-1] == "Режим: пошук речей. Модель версії 3, налаштування версії 2."
    runtime.gesture("long-center")
    assert speaker.said[-1] == "Вимикаюсь."
    assert runtime.stopped


def test_a_custom_joystick_mapping_from_the_website_is_used(tmp_path):
    joystick = dict(SETTINGS["joystick"], confirm="double-center", status="center")
    runtime, camera, speaker = make(tmp_path, settings=dict(SETTINGS, joystick=joystick))
    camera.seen = []

    runtime.gesture("center")
    assert speaker.said[-1].startswith("Режим: пошук речей.")


def test_voice_command_after_push_to_talk(tmp_path):
    runtime, camera, speaker = make(tmp_path, listener=FakeListener("що навколо"))
    camera.seen = [Detection("door", 0.95, 0.1, None)]

    runtime.gesture("hold-center")

    assert speaker.said[-1] == "Двері ліворуч."


def test_voice_find_by_class_name(tmp_path):
    runtime, camera, speaker = make(tmp_path, listener=FakeListener("знайди ключі"))
    camera.seen = [Detection("keys", 0.95, 0.9, 0.5)]

    runtime.gesture("hold-center")

    assert speaker.said[-1] == "Ключі праворуч, 0,5 метра."


def test_unknown_voice_command_and_no_microphone(tmp_path):
    runtime, _, speaker = make(tmp_path, listener=FakeListener("заспівай пісню"))
    runtime.gesture("hold-center")
    assert speaker.said[-1] == "Не зрозумів команду."

    runtime2, _, speaker2 = make(tmp_path / "other")
    runtime2.gesture("hold-center")
    assert speaker2.said[-1] == "Голосові команди вимкнено."


def test_says_that_the_camera_does_not_work_instead_of_i_see_nothing(tmp_path):
    runtime, camera, speaker = make(tmp_path, listener=FakeListener("знайди ключі"))
    camera.seen = [Detection("keys", 0.95, 0.5, None)]
    camera.problem = "cameraLost"

    runtime.gesture("center")  # find
    assert speaker.said[-1] == "Камера не працює. Перевірте кабель і перезапустіть пристрій."
    runtime.gesture("down")
    runtime.gesture("center")  # around
    assert speaker.said[-1].startswith("Камера не працює.")
    runtime.gesture("hold-center")  # by voice
    assert speaker.said[-1].startswith("Камера не працює.")

    camera.problem = "cameraStarting"
    runtime.gesture("center")
    assert speaker.said[-1] == "Камера ще вмикається. Спробуйте за кілька секунд."


def test_volume_never_goes_silent(tmp_path):
    runtime, _, speaker = make(tmp_path, settings=dict(SETTINGS, volume=0))
    runtime.start()
    assert speaker.volume == 20

    runtime.gesture("hold-down")

    assert speaker.volume == 20
    assert speaker.said[-1] == "Гучність 20."


def test_the_menu_has_only_modes_that_work(tmp_path):
    runtime, _, speaker = make(tmp_path)

    for _ in range(3):
        runtime.gesture("down")

    assert speaker.said == ["Що навколо.", "Налаштування.", "Пошук речей."]
