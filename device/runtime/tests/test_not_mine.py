"""«Це не мої»: a thing wrongly taken for the own one is remembered, and that can be taken back."""

from dataclasses import replace

import numpy as np
from helpers import install_package
from test_find_own import MINE, ByColour, like, own, thing
from test_runtime import FakeCamera, FakeListener, FakeSpeaker

from sensepath_runtime.not_mine import KEPT, NotMine
from sensepath_runtime.package import load_current
from sensepath_runtime.personal import PersonalItems
from sensepath_runtime.runtime import Runtime

#: More like the own thing than the limit asks, and still another person's.
ALIKE = like(0.96)


class Device:
    def __init__(self, tmp_path, *items) -> None:
        install_package(tmp_path)
        self.camera, self.speaker, self.listener = FakeCamera(), FakeSpeaker(), FakeListener("")
        self.now = 0.0
        self.memory = NotMine(tmp_path / "not-mine")
        personal = PersonalItems(list(items or [MINE]), ByColour(), not_mine=self.memory)
        self.runtime = Runtime(
            load_current(tmp_path), self.camera, self.speaker, self.listener, tmp_path, personal, clock=lambda: self.now
        )

    def hears(self, words: str, *seen) -> str:
        self.camera.seen = list(seen) or self.camera.seen
        self.listener.heard = words
        self.runtime.gesture("hold-center")
        return self.speaker.said[-1]


def test_a_refused_thing_is_not_named_again(tmp_path):
    device = Device(tmp_path)
    foreign = thing(ALIKE, 0.9, 0.1)
    assert device.hears("де мої ключі", foreign) == "Мої ключі ліворуч."

    said = device.hears("це не мої")

    assert said.startswith("Запам'ятав, це чужа річ. Якщо помилка, скажіть: таки мої. Мої ключі не бачу.")
    assert device.hears("де мої ключі").startswith("Мої ключі не бачу.")
    assert device.hears("де мої ключі", foreign, thing((1.0, 0.0, 0.0), 0.9, 0.9)) == "Мої ключі праворуч."


def test_the_words_around_it_do_not_matter(tmp_path):
    device = Device(tmp_path)
    device.hears("де мої ключі", thing(ALIKE, 0.9, 0.1))

    assert device.hears("ні це не мої а чиїсь гроші і ключі").startswith("Запам'ятав")


def test_without_room_on_the_disk_it_holds_until_the_device_is_turned_off(tmp_path):
    device = Device(tmp_path)
    (tmp_path / "not-mine").write_text("a file where the folder should be")
    device.hears("де мої ключі", thing(ALIKE, 0.9, 0.1))

    assert device.hears("не мої").startswith("Запам'ятав")
    assert device.hears("де мої ключі").startswith("Мої ключі не бачу.")
    assert device.hears("таки мої") == "Добре, вважаю цю річ вашою."


def test_a_mistaken_refusal_is_taken_back(tmp_path):
    device = Device(tmp_path)
    device.hears("де мої ключі", thing(ALIKE, 0.9, 0.1))
    device.hears("не мої")

    assert device.hears("таки мої") == "Добре, вважаю цю річ вашою."
    assert device.hears("де мої ключі") == "Мої ключі ліворуч."
    assert device.hears("таки мої") == "Немає чого скасовувати."


def test_only_a_thing_just_spoken_of_can_be_refused(tmp_path):
    device = Device(tmp_path)
    nothing = "Спершу запитайте, де ваша річ, а тоді скажіть, що це не вона."
    assert device.hears("це не мої", thing(ALIKE, 0.9, 0.1)) == nothing

    device.hears("де мої ключі")
    device.now += 61
    assert device.hears("це не мої") == nothing

    device.hears("де мої ключі")
    device.hears("що навколо")
    assert device.hears("це не мої") == nothing
    assert device.hears("де мої ключі") == "Мої ключі ліворуч."


def test_the_thing_that_the_device_leads_to_now_is_the_one_refused(tmp_path):
    device = Device(tmp_path)
    device.hears("де мої ключі", thing((0.0, 1.0, 0.0), 0.9, 0.9))
    device.camera.seen = [thing(ALIKE, 0.9, 0.1)]
    device.now += 5
    device.runtime.tick()
    assert device.speaker.said[-1] == "Мої ключі ліворуч."

    device.hears("це не мої")

    assert device.hears("де мої ключі").startswith("Мої ключі не бачу.")


def test_a_thing_that_has_left_the_view_can_still_be_refused(tmp_path):
    """The person has picked it up to look at it."""
    device = Device(tmp_path)
    device.hears("де мої ключі", thing(ALIKE, 0.9, 0.1))
    device.camera.seen = []
    device.now += 5
    device.runtime.tick()
    assert "не бачу" in device.speaker.said[-1]

    assert device.hears("це не мої").startswith("Запам'ятав")

    device.hears("де мої ключі")
    assert device.hears("це не мої").startswith("Спершу")  # nothing was named since


def test_of_two_own_things_with_one_name_the_right_one_learns_it(tmp_path):
    blue = replace(own("Мої ключі", (0.0, 0.0, 1.0)), item_id="blue")
    items = PersonalItems([blue, MINE], ByColour(), not_mine=NotMine(tmp_path))

    items.refuse(items.identify([thing(ALIKE, 0.9, 0.1)])[0])

    assert items.identify([thing(ALIKE, 0.9, 0.1)])[0].name is None
    assert items.identify([thing((0.0, 0.0, 1.0), 0.9, 0.1)])[0].name == "Мої ключі"


def test_a_refusal_is_about_one_own_thing_only(tmp_path):
    office = own("Ключі від роботи", like(0.9))
    device = Device(tmp_path, MINE, office)
    device.hears("де мої ключі", thing(ALIKE, 0.9, 0.1))

    device.hears("не мої")

    assert "робот" in device.hears("де ключі від роботи")
    assert not device.hears("де ключі від роботи").startswith("Ключі від роботи не бачу")


def test_it_is_remembered_after_the_device_was_off(tmp_path):
    class ByBytes(ByColour):
        def look(self, image):
            return super().look(image) / 200

    foreign = replace(thing(ALIKE, 0.9, 0.1), crop=np.full((4, 4, 3), np.array(ALIKE) * 200, np.uint8))
    items = PersonalItems([MINE], ByBytes(), not_mine=NotMine(tmp_path))
    spoken = items.identify([foreign])[0]
    assert spoken.name == "Мої ключі"
    assert items.refuse(spoken)

    later = PersonalItems([MINE], ByBytes(), not_mine=NotMine(tmp_path))

    assert later.identify([foreign])[0].name is None


def test_only_the_last_ones_are_kept_and_damaged_ones_left_out(tmp_path):
    memory = NotMine(tmp_path)
    for shade in range(KEPT + 2):
        memory.add("item-1", np.full((4, 4, 3), shade, np.uint8))
    assert [picture[0, 0, 0] for picture in memory.of("item-1")] == list(range(2, KEPT + 2))

    next((tmp_path / "item-1").iterdir()).write_bytes(b"half")
    assert len(memory.of("item-1")) == KEPT - 1
    assert memory.of("item-2") == []
