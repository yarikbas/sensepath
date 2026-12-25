"""After «знайди» the device leads to the thing."""

import pytest
from helpers import install_package
from test_find_own import BLUE, MINE, ByColour, thing
from test_runtime import FakeCamera, FakeListener, FakeSpeaker

from sensepath_runtime.package import load_current
from sensepath_runtime.personal import PersonalItems
from sensepath_runtime.ports import Detection
from sensepath_runtime.runtime import Runtime

NOT_SEEN = "Ключі не бачу. Повільно повертайтеся, я шукаю."


class Walk:
    """A person with the device; time goes only when told."""

    def __init__(self, tmp_path, heard: str = "знайди ключі", items=(), **package) -> None:
        install_package(tmp_path, **package)
        self.now = 100.0
        self.camera, self.speaker, self.listener = FakeCamera(), FakeSpeaker(), FakeListener(heard)
        personal = PersonalItems(list(items), ByColour())
        self.runtime = Runtime(
            load_current(tmp_path), self.camera, self.speaker, self.listener, tmp_path, personal, clock=lambda: self.now
        )

    def ask(self, *seen: Detection) -> str:
        self.camera.seen = list(seen)
        self.runtime.gesture("hold-center")
        return self.speaker.said[-1]

    def go(self, seconds: float, *seen: Detection) -> list[str]:
        """What is said while these things are in view."""
        self.camera.seen = list(seen)
        before = len(self.speaker.said)
        for _ in range(round(seconds * 2)):
            self.now += 0.5
            self.runtime.tick()
        return self.speaker.said[before:]


def keys(x: float, distance: float | None = None) -> Detection:
    return Detection("keys", 0.95, x, distance)


def test_tells_the_way_until_the_thing_is_within_reach(tmp_path):
    walk = Walk(tmp_path)
    assert walk.ask(keys(0.1, 2.5)) == "Ключі ліворуч, 2,5 метра."

    assert walk.go(5, keys(0.12, 2.4)) == []
    assert walk.go(5, keys(0.5, 2.4)) == ["Прямо, 2,5 метра."]
    assert walk.go(5, keys(0.5, 1.5)) == ["Прямо, 1,5 метра."]
    assert walk.go(5, keys(0.5, 0.5)) == ["Зовсім поруч, прямо."]
    assert walk.go(5, keys(0.9, 0.5)) == []


def test_does_not_waver_at_the_border_of_two_directions(tmp_path):
    walk = Walk(tmp_path)
    walk.ask(keys(0.32))
    assert walk.go(3, keys(0.34)) + walk.go(3, keys(0.32)) + walk.go(3, keys(0.35)) == []
    assert walk.go(3, keys(0.4)) == ["Прямо."]


def test_leaves_time_to_listen(tmp_path):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    assert walk.go(1.5, keys(0.5)) == []
    walk.speaker.is_speaking = True
    assert walk.go(5, keys(0.9)) == []
    walk.speaker.is_speaking = False
    assert walk.go(1, keys(0.9)) == ["Праворуч."]


def test_says_that_the_thing_is_lost_and_found_again(tmp_path):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    assert walk.go(2) == []  # a shaking hand
    assert walk.go(1, keys(0.1)) == []
    assert walk.go(5) == ["Ключі вже не бачу, востаннє ліворуч."]
    assert walk.go(1, keys(0.6)) == ["Ключі прямо."]


def test_looks_on_when_the_thing_is_not_in_view(tmp_path):
    walk = Walk(tmp_path)
    assert walk.ask() == NOT_SEEN
    assert walk.go(10) == []
    assert walk.go(1, keys(0.9)) == ["Ключі праворуч."]


def test_gives_up_after_a_while(tmp_path):
    walk = Walk(tmp_path)
    walk.ask()
    assert walk.go(40) == ["Досі не бачу. Більше не шукаю."]
    assert walk.go(5, keys(0.5)) == []


def test_is_silent_about_a_thing_nobody_walks_to(tmp_path):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    assert walk.go(70, keys(0.1)) == []
    assert walk.go(5, keys(0.9)) == []


def test_remembers_where_the_thing_was_a_moment_ago(tmp_path):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    walk.runtime.gesture("hold-left")
    walk.now += 5
    assert walk.ask() == "Ключі не бачу. 5 секунд тому було ліворуч. Повільно повертайтеся, я шукаю."
    walk.now += 60
    assert walk.ask() == NOT_SEEN


@pytest.mark.parametrize("gesture", ["hold-left", "down", "right", "double-center", "long-center"])
def test_another_command_ends_it(tmp_path, gesture):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    walk.runtime.gesture(gesture)
    assert walk.go(5, keys(0.9)) == []


def test_what_is_around_ends_it_too(tmp_path):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    walk.listener.heard = "що навколо"
    walk.ask(keys(0.1))
    assert walk.go(5, keys(0.9)) == []


@pytest.mark.parametrize("gesture", ["hold-up", "hold-down", "hold-right"])
def test_volume_and_repeat_do_not_end_it(tmp_path, gesture):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    walk.runtime.gesture(gesture)
    assert walk.go(5, keys(0.9)) == ["Праворуч."]


def test_never_leads_to_somebody_elses_thing(tmp_path):
    walk = Walk(tmp_path, "знайди мої ключі", [MINE])
    walk.ask(thing((1.0, 0.0, 0.0), 0.95, 0.1))
    other = thing(BLUE, 0.99, 0.9)
    assert walk.go(10, other) == ["Мої ключі вже не бачу, востаннє ліворуч."]
    walk.runtime.gesture("hold-left")
    assert walk.ask(other).startswith("Мої ключі не бачу. Є несхожа річ: ключі праворуч.")


def test_does_not_lead_to_a_thing_whose_owner_is_unknown(tmp_path):
    walk = Walk(tmp_path, "знайди мої ключі")
    walk.ask(keys(0.1))
    assert walk.go(10, keys(0.9, 1.5)) == []

    assert walk.ask() == NOT_SEEN
    assert walk.go(10, keys(0.9, 0.5)) == ["Не знаю, чиє це: ключі праворуч, 0,5 метра."]


def test_does_not_remember_a_thing_whose_owner_is_unknown(tmp_path):
    walk = Walk(tmp_path, "знайди мої ключі")
    assert walk.ask(keys(0.1)) == "Не знаю, чиє це: ключі ліворуч."
    walk.runtime.gesture("hold-left")
    assert walk.ask() == NOT_SEEN


def test_says_once_that_the_camera_has_stopped(tmp_path):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    walk.camera.problem = "cameraLost"
    assert walk.go(5) == ["Камера не працює. Перевірте кабель і перезапустіть пристрій."]


def test_a_bad_picture_does_not_end_the_thread(tmp_path, monkeypatch):
    walk = Walk(tmp_path)
    walk.ask(keys(0.1))
    calls = []

    def broken():
        calls.append(1)
        walk.runtime.stopped = len(calls) == 2
        raise ValueError("bad picture")

    monkeypatch.setattr("sensepath_runtime.runtime.GUIDE_SECONDS", 0)
    walk.camera.latest = broken
    walk.runtime.keep_guiding()
    assert len(calls) == 2


def test_speaks_english(tmp_path):
    from helpers import SETTINGS

    walk = Walk(tmp_path, "find keys", settings={**SETTINGS, "language": "en"})
    walk.ask(keys(0.1))
    assert walk.go(5) == ["I no longer see keys, last seen on the left."]
    walk.runtime.gesture("hold-left")
    assert "seconds ago it was on the left. Turn slowly" in walk.ask()
