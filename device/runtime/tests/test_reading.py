"""Reading text aloud: the mode, what is said about a page, and what calls the reading off."""

import threading

import numpy as np
import pytest
from test_runtime import FakeListener, make

from sensepath_runtime.package import load_current
from sensepath_runtime.ports import CameraUnavailableError, PageText, Word
from sensepath_runtime.runtime import Readers, Runtime
from sensepath_runtime.speech_text import Phrases

MILK = PageText(((Word("Молоко", 0.96), Word("2,5", 0.93), Word("%", 0.9)), (Word("Вжити", 0.95), Word("сьогодні", 0.95))))


def page(*rows: str, cut: tuple[str, ...] = (), **confidence: float) -> PageText:
    return PageText(tuple(tuple(Word(w, confidence.get(w, 0.95)) for w in row.split()) for row in rows), cut)


class Reader:
    """Reads only when the test lets it."""

    def __init__(self, text: PageText = MILK) -> None:
        self.text = text
        self.may_go_on = threading.Event()
        self.may_go_on.set()

    def __call__(self, picture: np.ndarray) -> PageText:
        assert picture.shape == (4, 4, 3)
        self.may_go_on.wait(5)
        return self.text


def device(tmp_path, readers, heard="прочитай"):
    runtime, camera, speaker = make(tmp_path, FakeListener(heard))
    camera.picture = lambda: np.zeros((4, 4, 3), np.uint8)
    runtime = Runtime(load_current(tmp_path), camera, speaker, FakeListener(heard), tmp_path, readers=readers)
    return runtime, camera, speaker


def wait_for_study() -> None:
    for thread in threading.enumerate():
        if thread.name == "study":
            thread.join(5)


def test_reads_what_is_in_front_of_the_camera(tmp_path):
    runtime, _, speaker = device(tmp_path, Readers(Reader()))
    runtime.gesture("down")
    runtime.gesture("down")
    runtime.gesture("center")
    wait_for_study()
    assert speaker.said == ["Що навколо.", "Читання тексту.", "Читаю.", "Молоко 2,5 %. Вжити сьогодні."]

    runtime.gesture("hold-right")
    assert speaker.said[-1] == "Молоко 2,5 %. Вжити сьогодні."


def test_reads_when_asked_by_voice(tmp_path):
    runtime, _, speaker = device(tmp_path, Readers(Reader()))
    runtime.gesture("hold-center")
    wait_for_study()
    assert speaker.said == ["Читаю.", "Молоко 2,5 %. Вжити сьогодні."]


@pytest.mark.parametrize("gesture", ["hold-left", "down", "center"])
def test_whatever_else_the_person_does_calls_the_reading_off(tmp_path, gesture):
    reader = Reader()
    reader.may_go_on.clear()
    runtime, _, speaker = device(tmp_path, Readers(reader))
    runtime.gesture("hold-center")
    runtime.gesture(gesture)
    said = list(speaker.said)
    reader.may_go_on.set()
    wait_for_study()
    assert speaker.said == said


def test_the_volume_does_not_call_it_off(tmp_path):
    reader = Reader()
    reader.may_go_on.clear()
    runtime, _, speaker = device(tmp_path, Readers(reader))
    runtime.gesture("hold-center")
    runtime.gesture("hold-up")
    reader.may_go_on.set()
    wait_for_study()
    assert speaker.said[-1] == "Молоко 2,5 %. Вжити сьогодні."


def test_stop_works_while_a_long_page_becomes_speech(tmp_path):
    runtime, _, speaker = device(tmp_path, Readers(Reader()))
    preparing, may_go_on = threading.Event(), threading.Event()

    def prepare(text):
        preparing.set()
        assert may_go_on.wait(5)
        return lambda: speaker.say(text)

    speaker.prepare = prepare
    runtime.gesture("hold-center")
    assert preparing.wait(5)
    stopping = threading.Thread(target=runtime.gesture, args=("hold-left",))
    stopping.start()
    stopping.join(timeout=2)
    assert not stopping.is_alive()
    may_go_on.set()
    wait_for_study()
    assert speaker.said == ["Читаю."]


def test_pages_asked_for_meanwhile_do_not_pile_up(tmp_path):
    reader = Reader()
    reader.may_go_on.clear()
    pictures, made = [], []

    def read(picture):
        pictures.append(picture)
        return reader(picture)

    runtime, _, speaker = device(tmp_path, Readers(read))
    prepare = speaker.prepare
    speaker.prepare = lambda text: made.append(text) or prepare(text)
    for _ in range(4):
        runtime.gesture("hold-center")
    reader.may_go_on.set()
    wait_for_study()
    assert len(pictures) <= 2  # the one that had begun and the last one
    assert len(made) == 1
    assert speaker.said == ["Читаю."] * 4 + ["Молоко 2,5 %. Вжити сьогодні."]


def test_a_repeated_page_is_not_turned_into_speech_again(tmp_path):
    runtime, _, speaker = device(tmp_path, Readers(Reader()))
    made = []

    def prepare(text):
        made.append(text)
        return lambda: speaker.said.append("ready page")

    speaker.prepare = prepare
    runtime.gesture("hold-center")
    wait_for_study()
    runtime.gesture("hold-right")
    runtime.gesture("hold-right")
    assert speaker.said == ["Читаю."] + ["ready page"] * 3
    assert len(made) == 1

    runtime.gesture("hold-up")
    louder = speaker.said[-1]
    runtime.gesture("hold-right")
    assert speaker.said[-2:] == [louder, louder] != ["ready page"] * 2


def test_says_why_it_cannot_read(tmp_path):
    def broken(_picture):
        raise OSError("tesseract is gone")

    runtime, camera, speaker = device(tmp_path, Readers(broken))
    runtime.gesture("hold-center")
    wait_for_study()
    assert speaker.said[-1] == "Не вдалося прочитати. Спробуйте ще раз."

    def lost():
        raise CameraUnavailableError("cameraLost")

    camera.picture = lost
    runtime.gesture("hold-center")
    wait_for_study()
    assert speaker.said[-1].startswith("Камера не працює.")


def test_the_mode_is_left_out_where_nothing_can_read(tmp_path):
    runtime, _, speaker = device(tmp_path, Readers())
    runtime.gesture("down")
    runtime.gesture("down")
    assert speaker.said[-1] == "Налаштування."
    runtime.gesture("hold-center")
    assert speaker.said[-1].startswith("Читати текст цей пристрій ще не вміє.")


@pytest.mark.parametrize(
    ("text", "said"),
    [
        (PageText(()), "Тексту не бачу. Піднесіть його до камери або відсуньте трохи далі."),
        (page("Увага! Ремонт ліфта", "з 12 до 15"), "Увага! Ремонт ліфта з 12 до 15."),
        (page("Кабінет 214", "Сімейний лікар"), "Кабінет 214. Сімейний лікар."),
        (page("Зберігати в темно-", "му місці"), "Зберігати в темному місці."),
        # A wrong digit cannot be heard, so the person is told that it may be one.
        (page("Парацетамол 500 мг", **{"500": 0.8}), "Парацетамол мабуть 500 мг."),
        (page("Вхід ~ | ліворуч"), "Вхід ліворуч."),
        (
            page("Вхід через жпц двері", "шщо", **{"жпц": 0.3, "шщо": 0.2}),
            "Вхід через двері. Частину тексту не розібрав.",
        ),
        (page("жпц", **{"жпц": 0.3}), "Бачу текст, але не можу прочитати. Вирівняйте сторінку й перевірте освітлення."),
        # Something is there: "I see no text" would be wrong.
        (PageText((), unread=2), "Бачу текст, але не можу прочитати. Вирівняйте сторінку й перевірте освітлення."),
        (
            PageText(page("Вхід ліворуч").rows, unread=2),
            "Вхід ліворуч. Частину тексту не розібрав.",
        ),
        (page("Рахунок", cut=("right", "below")), "Рахунок. Текст не вміщається: праворуч, знизу."),
    ],
)
def test_what_is_said_about_a_page(text, said):
    assert Phrases("uk").page(text) == said


def test_in_english():
    assert Phrases("en").page(page("Exit 5", cut=("left",), **{"5": 0.6})) == (
        "Exit probably 5. The text does not fit: on the left."
    )
