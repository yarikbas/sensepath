import pytest
from helpers import SETTINGS, install_package

from sensepath_runtime.package import load_current
from sensepath_runtime.ports import CameraUnavailableError, Detection, MicrophoneUnavailableError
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
        self.is_speaking = False

    def say(self, text: str) -> None:
        self.said.append(text)

    def prepare(self, text: str):
        return lambda: self.say(text)

    def stop(self) -> None:
        self.stopped += 1

    def speaking(self) -> bool:
        return self.is_speaking

    def configure(self, volume: int, rate: float) -> None:
        self.volume, self.rate = volume, rate


class FakeListener:
    def __init__(self, heard: str) -> None:
        self.heard = heard
        self.works = True
        self.expected: tuple[str, ...] = ()

    def hears(self) -> bool:
        return self.works

    def listen_once(self, expected: tuple[str, ...]) -> str:
        self.expected = expected
        if not self.works:
            raise MicrophoneUnavailableError
        return self.heard


def make(tmp_path, listener=None, settings=None, **package):
    install_package(tmp_path, settings=settings, **package)
    camera, speaker = FakeCamera(), FakeSpeaker()
    runtime = Runtime(load_current(tmp_path), camera, speaker, listener, tmp_path)
    return runtime, camera, speaker


def test_first_start_reads_the_disclaimer_once(tmp_path):
    runtime, _, speaker = make(tmp_path)

    runtime.start()
    first = list(speaker.said)
    speaker.said.clear()
    Runtime(runtime.package, FakeCamera(), speaker, None, tmp_path).start()

    # In one go: the next thing said would cut this one short.
    assert len(first) == 1
    assert "не є медичним виробом" in first[0]
    assert first[0].endswith("Готово. Режим: пошук речей.")
    assert speaker.said == ["Готово. Режим: пошук речей."]
    assert (speaker.volume, speaker.rate) == (80, 1.0)


def test_a_damaged_note_about_the_disclaimer_does_not_stop_the_start(tmp_path):
    runtime, _, speaker = make(tmp_path)
    (tmp_path / "runtime.json").write_text("", encoding="utf-8")

    runtime.start()

    assert "не є медичним виробом" in speaker.said[0]


def test_joystick_moves_between_modes_and_describes_around(tmp_path):
    runtime, camera, speaker = make(tmp_path)
    camera.seen = [Detection("keys", 0.95, 0.5, None)]

    runtime.gesture("down")
    assert speaker.said[-1] == "Що навколо."
    runtime.gesture("center")
    assert speaker.said[-1] == "Ключі прямо."
    runtime.gesture("up")
    runtime.gesture("up")
    assert speaker.said[-1] == "Під’єднання до сайту."


def test_find_mode_scrolls_through_classes_and_looks_for_one(tmp_path):
    runtime, camera, speaker = make(tmp_path)
    camera.seen = [Detection("uah-500", 0.9, 0.9, None)]

    runtime.gesture("right")
    assert speaker.said[-1] == "500 гривень."
    runtime.gesture("center")
    assert speaker.said[-1] == "500 гривень праворуч."
    runtime.gesture("right")
    runtime.gesture("center")
    assert speaker.said[-1] == "Ключі не бачу. Повільно повертайтеся, я шукаю."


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


ASK_OFF = "Щоб вимкнути пристрій, повторіть команду."


def test_one_long_press_does_not_leave_the_person_without_the_device(tmp_path):
    runtime, _, speaker = make(tmp_path)

    runtime.gesture("long-center")
    assert speaker.said[-1] == ASK_OFF
    assert not runtime.stopped

    runtime.gesture("long-center")
    assert speaker.said[-1] == "Вимикаюсь."
    assert runtime.stopped


@pytest.mark.parametrize("gesture", ["center", "hold-up", "hold-left"])
def test_another_press_takes_the_question_back(tmp_path, gesture):
    runtime, camera, speaker = make(tmp_path)
    camera.seen = []

    for press in ("long-center", gesture, "long-center"):
        runtime.gesture(press)

    assert speaker.said[-1] == ASK_OFF
    assert not runtime.stopped


def test_the_question_is_forgotten_after_a_while(tmp_path):
    now = 0.0
    install_package(tmp_path)
    speaker = FakeSpeaker()
    runtime = Runtime(load_current(tmp_path), FakeCamera(), speaker, None, tmp_path, clock=lambda: now)

    runtime.gesture("long-center")
    now = 11.0
    runtime.gesture("long-center")

    assert speaker.said[-1] == ASK_OFF
    assert not runtime.stopped


def test_a_misheard_word_does_not_turn_the_device_off(tmp_path):
    runtime, _, speaker = make(tmp_path, listener=FakeListener("вимкнись"))

    runtime.gesture("hold-center")
    assert not runtime.stopped
    runtime.gesture("hold-center")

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


STARTER = (
    *(f"uah-{n}" for n in (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000)),
    *("keys", "wallet", "phone", "glasses", "bank-card", "cup", "plate", "bottle"),
    *("remote-control", "headphones", "bag", "door", "chair", "table", "my-cup"),
)


@pytest.mark.parametrize(
    ("heard", "label"),
    [
        ("знайди сумку", "bag"),
        ("де моя сумка", "bag"),
        ("знайди будь ласка гаманець", "wallet"),
        ("знайди ключа", "keys"),
        ("де мої ключі", "keys"),
        ("знайди чашку", "cup"),
        ("знайди мою чашку", "my-cup"),
        ("де моя чашка", "my-cup"),
        ("знайди стілець", "chair"),
        ("знайди стіл", "table"),
        ("знайди двері", "door"),
        ("де пляшка", "bottle"),
        ("знайди тарілку", "plate"),
        ("де окуляри", "glasses"),
        ("де навушники", "headphones"),
        ("знайди пульт", "remote-control"),
        ("знайди телефон", "phone"),
        ("знайди банківську картку", "bank-card"),
        ("знайди картку", "bank-card"),
        ("знайди сто гривень", "uah-100"),
        ("знайди п'ятсот гривень", "uah-500"),
        ("знайди п’ятсот", "uah-500"),
        ("знайди п'ять гривень", "uah-5"),
        ("знайди п'ятдесят гривень", "uah-50"),
        ("знайди двадцять гривень", "uah-20"),
        ("знайди тисячу гривень", "uah-1000"),
        ("знайди одну гривню", "uah-1"),
        ("знайди дві гривні", "uah-2"),
        ("де двісті гривень", "uah-200"),
        ("знайди 100 гривень", "uah-100"),
    ],
)
def test_understands_how_people_say_it(tmp_path, heard, label):
    runtime, camera, speaker = make(
        tmp_path, listener=FakeListener(heard), labels=STARTER, names={"my-cup": "Моя чашка", "bag": "Сумка"}
    )
    camera.seen = [Detection(label, 0.95, 0.1, None)]

    runtime.gesture("hold-center")

    assert speaker.said[-1].endswith("ліворуч."), speaker.said[-1]


@pytest.mark.parametrize(
    "heard", ["знайди мою парасольку", "знайди гривні", "знайди три гривні", "де двадцять п'ять гривень", "знайди", "де мої"]
)
def test_does_not_look_for_something_else_instead(tmp_path, heard):
    runtime, _, speaker = make(tmp_path, listener=FakeListener(heard), labels=STARTER, names={"my-cup": "Моя чашка"})

    runtime.gesture("hold-center")

    assert speaker.said[-1] == "Не зрозумів команду."


@pytest.mark.parametrize(
    ("heard", "label"),
    [
        ("find the keys", "keys"),
        ("where is my key", "keys"),
        ("find the bank card", "bank-card"),
        ("find five hundred hryvnias", "uah-500"),
        ("find one hundred", "uah-100"),
        ("find five hryvnias", "uah-5"),
    ],
)
def test_understands_english(tmp_path, heard, label):
    runtime, camera, speaker = make(
        tmp_path, listener=FakeListener(heard), settings=dict(SETTINGS, language="en"), labels=STARTER
    )
    camera.seen = [Detection(label, 0.95, 0.1, None)]

    runtime.gesture("hold-center")

    assert speaker.said[-1].endswith("on the left."), speaker.said[-1]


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

    for _ in range(4):
        runtime.gesture("down")

    assert speaker.said == ["Що навколо.", "Налаштування.", "Під’єднання до сайту.", "Пошук речей."]


def test_the_device_is_silent_while_it_listens(tmp_path):
    runtime, _, speaker = make(tmp_path, FakeListener("гучніше"))
    before = speaker.stopped

    class Listening(FakeListener):
        def listen_once(self, expected):
            assert speaker.stopped == before + 1
            return super().listen_once(expected)

    runtime._listener = Listening("гучніше")
    runtime.action("pushToTalk")
    assert speaker.said[-1].startswith("Гучність")
