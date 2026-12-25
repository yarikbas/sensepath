from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from test_reading import device, wait_for_study
from test_runtime import FakeListener

from sensepath_runtime.adapters.banknotes import BanknoteFinder
from sensepath_runtime.package import Settings
from sensepath_runtime.ports import Banknote
from sensepath_runtime.runtime import Readers
from sensepath_runtime.speech_text import Phrases

PICTURES = Path(__file__).parent / "pictures"
SETTINGS = Settings.from_json({})


def picture(name: str) -> np.ndarray:
    return np.asarray(Image.open(PICTURES / name).convert("RGB"))


@pytest.fixture(scope="module")
def find() -> BanknoteFinder:
    return BanknoteFinder.open()


def test_every_note_whatever_its_side_and_turn_and_though_half_hidden(find):
    notes = find(picture("banknotes.jpg"))
    assert [(note.value, note.accepted) for note in notes] == [(500, True), (5, False), (20, True)]
    assert [round(note.x, 1) for note in notes] == pytest.approx([0.2, 0.3, 0.7], abs=0.11)


def test_nothing_but_a_note_is_a_note(find):
    assert find(picture("bill.jpg")) == []
    assert find(np.zeros((480, 640, 3), np.uint8)) == []


@pytest.mark.parametrize(
    ("notes", "said"),
    [
        ([], "Купюри не бачу. Розправте її й тримайте перед камерою."),
        ([Banknote(200, 0.5)], "200 гривень."),
        ([Banknote(200, 0.2), Banknote(50, 0.9)], "200 гривень ліворуч, 50 гривень праворуч. Разом 250 гривень."),
        ([Banknote(2, 0.5, accepted=False)], "2 гривні. Такі старі купюри вже не приймають: 2."),
        (
            [Banknote(20, 0.1), Banknote(1, 0.5, accepted=False), Banknote(2000, 0.9)],
            "20 гривень ліворуч, 1 гривня прямо, 2000 гривень праворуч. Разом 2020 гривень. "
            "Такі старі купюри вже не приймають: 1.",
        ),
    ],
)
def test_what_is_said_about_the_notes(notes, said):
    assert Phrases("uk").money(notes, SETTINGS) == said


def test_in_english():
    assert Phrases("en").money([Banknote(20, 0.1), Banknote(50, 0.9)], SETTINGS) == (
        "20 hryvnias on the left, 50 hryvnias on the right. 70 hryvnias in all."
    )


@pytest.mark.parametrize("asked", ["яка це купюра", "скільки грошей у руці"])
def test_answers_when_asked_by_voice(tmp_path, asked):
    runtime, _, speaker = device(tmp_path, Readers(money=lambda _picture: [Banknote(200, 0.5)]), asked)
    runtime.gesture("hold-center")
    wait_for_study()
    assert speaker.said == ["Дивлюся.", "200 гривень."]


def test_is_a_mode_of_its_own(tmp_path):
    runtime, _, speaker = device(tmp_path, Readers(money=lambda _picture: []))
    for gesture in ("down", "down", "center"):
        runtime.gesture(gesture)
    wait_for_study()
    assert speaker.said[1:] == ["Купюри.", "Дивлюся.", "Купюри не бачу. Розправте її й тримайте перед камерою."]


def test_says_that_it_cannot(tmp_path):
    runtime, _, speaker = device(tmp_path, Readers())
    runtime._listener = FakeListener("яка купюра")
    runtime.gesture("hold-center")
    assert speaker.said[-1].startswith("Впізнавати купюри цей пристрій ще не вміє.")
