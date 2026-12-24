import pytest

from sensepath_runtime.latest_frame import LatestFrame
from sensepath_runtime.ports import CameraUnavailableError, Detection

KEYS = Detection("keys", 0.9, 0.5, None)


class Clock:
    now = 100.0

    def __call__(self) -> float:
        return self.now


def problem(frame: LatestFrame) -> str:
    with pytest.raises(CameraUnavailableError) as error:
        frame.get()
    return error.value.phrase


def test_gives_what_the_camera_saw_last():
    frame = LatestFrame(Clock())
    frame.put([KEYS])

    assert frame.get() == [KEYS]


def test_the_age_counts_from_the_picture_not_from_the_answer_of_a_slow_detector():
    clock = Clock()
    frame = LatestFrame(clock)
    taken = frame.now()
    clock.now += 2.0
    frame.put([KEYS], taken)

    clock.now += 0.9
    assert frame.get() == [KEYS]
    clock.now += 0.2
    assert problem(frame) == "cameraLost"


def test_an_old_picture_is_not_passed_off_as_the_present():
    clock = Clock()
    frame = LatestFrame(clock)
    frame.put([KEYS])

    clock.now += 2.9
    assert frame.get() == [KEYS]
    clock.now += 0.2
    assert problem(frame) == "cameraLost"

    frame.put([])  # the camera is back
    assert frame.get() == []


def test_a_camera_that_never_gave_a_picture_is_starting_at_first_and_then_broken():
    clock = Clock()
    frame = LatestFrame(clock)

    assert problem(frame) == "cameraStarting"
    clock.now += 16
    assert problem(frame) == "cameraLost"
