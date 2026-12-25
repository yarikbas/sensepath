"""«Знайди мої ключі» must never point at somebody else's keys."""

import numpy as np
import pytest
from helpers import SETTINGS, install_package
from test_runtime import FakeCamera, FakeListener, FakeSpeaker

from sensepath_runtime.package import load_current
from sensepath_runtime.personal import ColorHistogramMatcher, PersonalItem, PersonalItems
from sensepath_runtime.ports import Detection
from sensepath_runtime.runtime import Runtime

RED, BLUE, GREEN = (1.0, 0.0, 0.0), (0.0, 0.0, 1.0), (0.0, 1.0, 0.0)


class ByColour(ColorHistogramMatcher):
    """The colour of the first pixel is the whole look."""

    def look(self, image: np.ndarray) -> np.ndarray:
        return image[0, 0].astype(float)


def thing(colour, confidence: float, x: float, label: str = "keys") -> Detection:
    return Detection(label, confidence, x, None, crop=np.array([[colour]]))


def own(name: str, colour, label: str = "keys") -> PersonalItem:
    return PersonalItem(name, name, label, (np.array(colour),))


def ask(tmp_path, heard: str, seen: list[Detection], *items: PersonalItem, **package) -> str:
    install_package(tmp_path, **package)
    camera, speaker = FakeCamera(), FakeSpeaker()
    camera.seen = seen
    personal = PersonalItems(list(items), ByColour())
    Runtime(load_current(tmp_path), camera, speaker, FakeListener(heard), tmp_path, personal).gesture("hold-center")
    return speaker.said[-1]


MINE = own("Мої ключі", RED)


def test_points_at_the_own_thing_also_when_another_one_is_clearer(tmp_path):
    said = ask(tmp_path, "знайди мої ключі", [thing(RED, 0.9, 0.1), thing(BLUE, 0.99, 0.9)], MINE)
    assert said == "Мої ключі ліворуч."


def test_something_too_uncertain_to_be_named_does_not_take_the_name(tmp_path):
    almost = (0.9, 0.0, 0.0)
    said = ask(tmp_path, "знайди мої ключі", [thing(almost, 0.9, 0.1), thing(RED, 0.3, 0.9)], MINE)
    assert said == "Схоже, мої ключі ліворуч."


def like(closeness: float):
    """A thing as close to ``RED`` as told."""
    return (closeness, (1 - closeness**2) ** 0.5, 0.0)


@pytest.mark.parametrize(
    ("closeness", "confidence", "said"),
    [
        (0.95, 0.9, "Мої ключі ліворуч."),
        (0.95, 0.7, "Мабуть, мої ключі ліворуч."),
        (0.85, 0.9, "Схоже, мої ключі ліворуч."),
        (0.85, 0.55, "Схоже, мої ключі ліворуч."),  # one doubt is enough
        (0.6, 0.9, "Мої ключі не бачу. Є несхожа річ: ключі ліворуч. Повільно повертайтеся, я шукаю."),
    ],
)
def test_the_more_alike_the_surer_the_answer(tmp_path, closeness, confidence, said):
    assert ask(tmp_path, "знайди мої ключі", [thing(like(closeness), confidence, 0.1)], MINE) == said


def test_in_percent_the_doubt_is_said_too(tmp_path):
    settings = dict(SETTINGS, uncertainty="percent")
    said = ask(tmp_path, "знайди мої ключі", [thing(like(0.85), 0.9, 0.1)], MINE, settings=settings)
    assert said == "Схоже, мої ключі, 90 відсотків, ліворуч."


def test_says_that_a_thing_in_sight_is_another_one(tmp_path):
    said = ask(tmp_path, "знайди мої ключі", [thing(BLUE, 0.7, 0.9)], MINE)
    assert said == "Мої ключі не бачу. Є несхожа річ: мабуть, ключі праворуч. Повільно повертайтеся, я шукаю."
    assert ask(tmp_path / "2", "знайди мої ключі", [], MINE) == "Мої ключі не бачу. Повільно повертайтеся, я шукаю."


def test_does_not_pretend_to_know_whose_it_is(tmp_path):
    said = ask(tmp_path, "де мої ключі", [thing(BLUE, 0.9, 0.9)])
    assert said == "Не знаю, чиє це: ключі праворуч."


@pytest.mark.parametrize("heard", ["знайди мої ключі", "де ключі від дачі"])
def test_an_own_thing_may_be_called_anything(tmp_path, heard):
    said = ask(tmp_path, heard, [thing(BLUE, 0.99, 0.9), thing(RED, 0.7, 0.1)], own("Ключі від дачі", RED))
    assert said == "Мабуть, ключі від дачі ліворуч."


def test_mine_means_any_of_the_own_things_of_the_kind(tmp_path):
    items = own("Ключі від дачі", RED), own("Ключі від машини", GREEN)
    assert ask(tmp_path, "де мої ключі", [thing(GREEN, 0.9, 0.5)], *items) == "Ключі від машини прямо."
    assert (
        ask(tmp_path / "2", "де мої ключі", [], *items)
        == "Ключі від дачі, ключі від машини не бачу. Повільно повертайтеся, я шукаю."
    )


def test_any_keys_will_do_but_the_own_ones_first(tmp_path):
    both = [thing(BLUE, 0.99, 0.9), thing(RED, 0.9, 0.1)]
    assert ask(tmp_path, "знайди ключі", both, MINE) == "Мої ключі ліворуч."
    assert ask(tmp_path / "2", "знайди ключі", both[:1], MINE) == "Ключі праворуч."


@pytest.mark.parametrize(
    ("heard", "name", "label", "answer"),
    [
        ("знайди ключі", "Ключі", "keys", "Ключі праворуч."),
        ("знайди картку", "Моя картка", "bank-card", "Банківська картка праворуч."),
    ],
)
def test_without_my_a_name_that_fits_both_means_any_thing(tmp_path, heard, name, label, answer):
    stranger = [thing(BLUE, 0.99, 0.9, label)]
    assert ask(tmp_path, heard, stranger, own(name, RED, label), labels=("keys", "bank-card")) == answer


def test_own_things_come_first_when_scrolling(tmp_path):
    install_package(tmp_path)
    camera, speaker = FakeCamera(), FakeSpeaker()
    camera.seen = [thing(BLUE, 0.99, 0.9), thing(RED, 0.9, 0.1)]
    runtime = Runtime(load_current(tmp_path), camera, speaker, None, tmp_path, PersonalItems([MINE], ByColour()))

    runtime.gesture("center")
    assert speaker.said[-1] == "Мої ключі ліворуч."
    for name in ("Ключі.", "500 гривень.", "Мої ключі."):
        runtime.gesture("right")
        assert speaker.said[-1] == name


def test_a_kind_that_is_switched_off_is_not_offered(tmp_path):
    settings = dict(SETTINGS, activeClasses=["uah-500"])
    said = ask(tmp_path, "знайди мої ключі", [thing(RED, 0.9, 0.1)], MINE, settings=settings)
    assert said == "Не зрозумів команду."


def test_speaks_english(tmp_path):
    settings = dict(SETTINGS, language="en")
    seen = [thing(BLUE, 0.9, 0.9)]
    assert ask(tmp_path, "find my keys", seen, own("My keys", RED), settings=settings) == (
        "I do not see my keys. There is one that looks different: keys on the right. Turn slowly, I am looking."
    )
    assert ask(tmp_path / "2", "find my keys", seen, settings=settings) == "I do not know whose it is: keys on the right."
