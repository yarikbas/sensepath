"""One picture may be blurred or lit badly, so an own thing is judged by several of them."""

from helpers import install_package
from test_find_own import MINE, RED, ByColour, like, own, thing
from test_runtime import FakeCamera, FakeListener, FakeSpeaker

from sensepath_runtime import runtime as runtime_module
from sensepath_runtime.package import load_current
from sensepath_runtime.personal import PersonalItems
from sensepath_runtime.runtime import Runtime

GOOD, POOR = like(0.95), like(0.72)


def names(items: PersonalItems, *frames: tuple[float, list]) -> list[list[str | None]]:
    return [[d.name for d in items.identify(found, now)] for now, found in frames]


def test_one_poor_picture_does_not_take_the_name_away():
    items = PersonalItems([MINE], ByColour())

    assert (
        names(
            items,
            (0.0, [thing(GOOD, 0.9, 0.5)]),
            (0.5, [thing(GOOD, 0.9, 0.5)]),
            (1.0, [thing(POOR, 0.9, 0.5)]),
        )
        == [["Мої ключі"]] * 3
    )


def test_one_lucky_picture_does_not_give_the_name():
    items = PersonalItems([MINE], ByColour())

    assert (
        names(
            items,
            (0.0, [thing(POOR, 0.9, 0.5)]),
            (0.5, [thing(POOR, 0.9, 0.5)]),
            (1.0, [thing(GOOD, 0.9, 0.5)]),
        )
        == [[None]] * 3
    )


def test_what_was_seen_long_ago_elsewhere_or_looks_different_does_not_count():
    for now, x, first in ((5.0, 0.5, POOR), (0.5, 0.95, POOR), (0.5, 0.5, like(0.1))):
        items = PersonalItems([MINE], ByColour())
        assert names(items, (0.0, [thing(first, 0.9, 0.5)]), (now, [thing(GOOD, 0.9, x)]))[1] == ["Мої ключі"]


def test_two_alike_things_side_by_side_are_judged_anew():
    """It cannot be told which of them is which, and mixing them up would be worse than one picture."""
    items = PersonalItems([MINE], ByColour())
    items.identify([thing(POOR, 0.9, 0.4), thing(POOR, 0.9, 0.6)], 0.0)

    assert names(items, (0.5, [thing(GOOD, 0.9, 0.4), thing(POOR, 0.9, 0.6)])) == [["Мої ключі", None]]


def test_the_same_picture_counts_once():
    items = PersonalItems([MINE], ByColour())
    poor = thing(POOR, 0.9, 0.5)

    items.identify([thing(GOOD, 0.9, 0.5)], 0.0)
    items.identify([thing(GOOD, 0.9, 0.5)], 0.3)
    for now in (0.6, 0.7, 0.8, 0.9):
        named = items.identify([poor], now)

    assert named[0].name == "Мої ключі"


def test_each_own_thing_gets_the_thing_that_is_left():
    """Both are most like the first picture; the second one is the next best for the other name."""
    home, office = own("Ключі від дому", RED), own("Ключі від роботи", like(0.9))
    items = PersonalItems([home, office], ByColour())
    other = (0.8, 0.0, 0.0)

    named = items.identify([thing((1.1, 0.0, 0.0), 0.9, 0.2), thing(other, 0.9, 0.8)])

    assert [d.name for d in named] == ["Ключі від дому", None]
    assert [d.name for d in items.identify([thing((1.1, 0.0, 0.0), 0.9, 0.2), thing(like(0.9), 0.9, 0.8)])] == [
        "Ключі від дому",
        "Ключі від роботи",
    ]


def test_two_own_things_that_look_the_same_are_not_told_for_sure():
    items = PersonalItems([own("Ключі від дому", RED), own("Ключі від роботи", like(0.99))], ByColour())

    named = items.identify([thing(RED, 0.9, 0.5)])[0]

    assert (named.name, named.surely_own) == ("Ключі від дому", False)


class Film(FakeCamera):
    """Every look shows the next picture."""

    def __init__(self, *frames) -> None:
        super().__init__()
        self._frames = list(frames)

    def latest(self):
        return self._frames.pop(0) if len(self._frames) > 1 else self._frames[0]


def ask(tmp_path, monkeypatch, *frames) -> tuple[str, list[float]]:
    install_package(tmp_path)
    paused: list[float] = []
    monkeypatch.setattr(runtime_module.time, "sleep", paused.append)
    speaker = FakeSpeaker()
    personal = PersonalItems([MINE], ByColour())
    runtime = Runtime(load_current(tmp_path), Film(*frames), speaker, FakeListener("де мої ключі"), tmp_path, personal)
    runtime.gesture("hold-center")
    return speaker.said[-1], paused


def test_the_answer_waits_for_three_pictures(tmp_path, monkeypatch):
    poor, good = [thing(POOR, 0.9, 0.1)], [thing(GOOD, 0.9, 0.1)]

    said, paused = ask(tmp_path, monkeypatch, poor, good, [thing(GOOD, 0.9, 0.1)])

    assert said == "Мої ключі ліворуч."
    assert paused == [runtime_module.FRAME_SECONDS] * 2


def test_a_thing_that_one_picture_misses_is_still_there(tmp_path, monkeypatch):
    good = [thing(GOOD, 0.9, 0.1)]

    assert ask(tmp_path, monkeypatch, good, [thing(GOOD, 0.9, 0.1)], [])[0] == "Мої ключі ліворуч."


def test_another_ones_thing_that_stays_in_view_does_not_hide_the_own_one(tmp_path, monkeypatch):
    def both():
        return [thing(GOOD, 0.9, 0.1), thing(like(0.1), 0.9, 0.9)]

    assert ask(tmp_path, monkeypatch, both(), both(), [both()[1]])[0] == "Мої ключі ліворуч."


def test_a_first_lucky_picture_gives_way_to_the_next_ones(tmp_path, monkeypatch):
    lucky, poor = [thing(GOOD, 0.9, 0.1)], [thing(like(0.6), 0.9, 0.1)]

    assert ask(tmp_path, monkeypatch, lucky, poor, [thing(like(0.6), 0.9, 0.1)])[0] != "Мої ключі ліворуч."


def test_without_such_a_thing_in_view_nobody_waits(tmp_path, monkeypatch):
    said, paused = ask(tmp_path, monkeypatch, [thing(GOOD, 0.9, 0.1, label="cup")])

    assert said.startswith("Мої ключі не бачу.")
    assert paused == []


def test_numbers_of_pictures_do_not_pile_up():
    items = PersonalItems([MINE], ByColour())
    for n in range(20):
        items.identify([thing(POOR, 0.9, 0.5)], n * 0.5)
    for n in range(20, 24):
        named = items.identify([thing(GOOD, 0.9, 0.5)], n * 0.5)

    assert named[0].name == "Мої ключі"


def test_a_slow_camera_is_waited_for_until_it_has_another_picture(tmp_path, monkeypatch):
    """A detector on the computer may need longer than the pause: the same lucky picture must not count three times."""
    lucky, poor = [thing(GOOD, 0.9, 0.1)], [thing(like(0.6), 0.9, 0.1)]
    monkeypatch.setattr(runtime_module, "SLOW_SECONDS", 2.0)

    said, paused = ask(tmp_path, monkeypatch, lucky, lucky, lucky, poor, poor, [thing(like(0.6), 0.9, 0.1)])

    assert said != "Мої ключі ліворуч."
    assert paused.count(runtime_module.CHECK_SECONDS) == 3


def test_a_camera_without_another_picture_does_not_hold_the_answer_for_long(tmp_path, monkeypatch):
    monkeypatch.setattr(runtime_module, "SLOW_SECONDS", 2.0)
    still = [thing(GOOD, 0.9, 0.1)]

    said, paused = ask(tmp_path, monkeypatch, still)

    assert said == "Мої ключі ліворуч."
    assert sum(paused) <= 2.0 + 2 * runtime_module.FRAME_SECONDS


def test_the_same_picture_is_not_judged_anew_when_no_other_comes(tmp_path, monkeypatch):
    """By then the pictures before are forgotten, and one lucky picture alone would give the name."""
    judged: list[int] = []
    identify = PersonalItems.identify
    monkeypatch.setattr(PersonalItems, "identify", lambda *given: judged.append(1) or identify(*given))

    ask(tmp_path, monkeypatch, [thing(GOOD, 0.9, 0.1)])

    assert len(judged) == 1
