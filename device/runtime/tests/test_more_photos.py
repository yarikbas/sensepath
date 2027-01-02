"""«Перевір пристрій» also says which own things need better photos, and only when a photo more would help."""

import numpy as np
import pytest
from helpers import install_package
from test_personal import BLUE, RED, add_personal
from test_runtime import FakeCamera, FakeListener, FakeSpeaker

from sensepath_runtime.package import load_current
from sensepath_runtime.personal import ColorHistogramMatcher, PersonalItem, PersonalItems
from sensepath_runtime.runtime import Runtime

CHECKED = "Камера працює. Мікрофон працює. Модель версії 3, видів речей: 2."


class Sides:
    """Every photo is an angle; the nearer two angles, the more alike the photos."""

    threshold = 0.68
    sure_threshold = 0.76
    varied = 0.7

    def look(self, image):
        return image

    def compare(self, look, reference):
        return 1 - abs(look - reference)


def own(*angles: float, name: str = "мої ключі", seen: bool = True) -> PersonalItem:
    return PersonalItem(name, name, "keys", angles, seen)


def advice(*items: PersonalItem) -> dict[str, str]:
    return {item.name: need for item, need in PersonalItems(list(items), Sides()).photos_needed()}


def test_photos_from_very_different_sides_leave_gaps_between_them():
    assert advice(own(0.0, 0.4, 0.8)) == {"мої ключі": "moreSides"}


def test_photos_that_are_close_enough_to_each_other_are_enough():
    assert advice(own(0.0, 0.2, 0.4)) == {}


def test_a_seventh_photo_is_not_asked_for():
    assert advice(own(0.0, 0.4, 0.8, 1.2, 1.6)) == {"мої ключі": "moreSides"}
    assert advice(own(0.0, 0.4, 0.8, 1.2, 1.6, 2.0)) == {}


def test_a_single_photo_is_never_enough():
    assert advice(own(0.0)) == {"мої ключі": "moreSides"}


def test_a_thing_that_is_on_none_of_its_photos_needs_others():
    assert advice(own(0.0, 0.1, seen=False), own(0.0, 0.1, name="моя сумка")) == {"мої ключі": "notOnPhotos"}


def test_colours_cannot_tell_sides_apart():
    look = ColorHistogramMatcher().look
    different = tuple(look(np.full((8, 8, 3), colour, np.uint8)) for colour in (RED, BLUE))
    assert PersonalItems([PersonalItem("i1", "мої ключі", "keys", different)], ColorHistogramMatcher()).photos_needed() == []


def test_without_own_things_nothing_is_needed():
    assert PersonalItems.empty().photos_needed() == []


@pytest.mark.parametrize(("found", "seen"), [(None, False), (np.zeros((4, 4, 3), np.uint8), True)])
def test_loading_remembers_whether_the_thing_was_seen(tmp_path, found, seen):
    add_personal(install_package(tmp_path), [("i1", "мої ключі", "keys", [RED])])
    package = load_current(tmp_path)

    items = PersonalItems.load(package.personal_path, ColorHistogramMatcher(), lambda *_: found)

    assert [item.seen for item in items.items] == [seen]


def test_without_a_finder_nobody_has_looked_for_the_thing(tmp_path):
    add_personal(install_package(tmp_path), [("i1", "мої ключі", "keys", [RED])])

    items = PersonalItems.load(load_current(tmp_path).personal_path, ColorHistogramMatcher())

    assert [item.seen for item in items.items] == [True]


@pytest.mark.parametrize(
    ("items", "added"),
    [
        ([own(0.0, 0.1, 0.2)], ""),
        ([own(0.0, 0.4)], " Щоб я краще впізнавав предмет, сфотографуйте його з іншого боку: мої ключі."),
        (
            [own(0.0, 0.4), own(0.0, 0.4, name="моя сумка"), own(0.0, name="мій телефон", seen=False)],
            " На фото погано видно предмет. Сфотографуйте його зблизька: мій телефон."
            " Щоб я краще впізнавав предмет, сфотографуйте його з іншого боку: мої ключі, моя сумка.",
        ),
    ],
)
def test_the_check_says_it(tmp_path, items, added):
    install_package(tmp_path)
    device = Runtime(
        load_current(tmp_path),
        FakeCamera(),
        FakeSpeaker(),
        FakeListener("перевір пристрій"),
        tmp_path,
        PersonalItems(items, Sides()),
    )

    device.gesture("hold-center")

    assert device._speaker.said == [CHECKED + added]
