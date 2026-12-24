from collections import deque
from dataclasses import dataclass
from datetime import timedelta

from sensepath_runtime.adapters.same_frame import RecentDepth, SameFrame


@dataclass
class Message:
    """Just what a DepthAI message says about when it was taken."""

    number: int
    ms: int

    def getSequenceNum(self) -> int:  # noqa: N802 - DepthAI's name
        return self.number

    def getTimestampDevice(self) -> timedelta:  # noqa: N802 - DepthAI's name
        return timedelta(milliseconds=self.ms)


class Queue:
    def __init__(self, *messages: Message) -> None:
        self.waiting = deque(messages)

    def get(self) -> Message:
        return self.waiting.popleft()

    def tryGetAll(self) -> list[Message]:  # noqa: N802 - DepthAI's name
        messages = list(self.waiting)
        self.waiting.clear()
        return messages


def test_the_depth_of_the_same_moment_is_used_not_the_newest():
    answer, picture = Message(7, 1000), Message(7, 1000)
    depth = Queue(Message(20, 970), Message(21, 1003), Message(22, 1036), Message(28, 1240))

    assert SameFrame(Queue(answer), Queue(picture), depth).next() == (answer, picture, Message(21, 1003))


def test_depth_that_came_early_waits_for_a_slow_detector():
    depth = Queue(Message(1, 100))
    frames = SameFrame(Queue(Message(1, 100), Message(2, 200)), Queue(Message(1, 100), Message(2, 200)), depth)
    assert frames.next()[2] == Message(1, 100)

    depth.waiting.extend([Message(2, 210), Message(3, 500)])
    assert frames.next()[2] == Message(2, 210)


def test_old_depth_is_not_reused_when_the_stereo_pair_stops():
    pictures = [Message(1, 100), Message(2, 900)]
    frames = SameFrame(Queue(*pictures), Queue(*pictures), Queue(Message(1, 100)))

    assert frames.next()[2] == Message(1, 100)
    assert frames.next()[2] is None


def test_a_picture_the_detector_did_not_see_is_skipped():
    pictures = Queue(Message(3, 90), Message(4, 130))

    assert SameFrame(Queue(Message(4, 130)), pictures, Queue()).next()[1] == Message(4, 130)


def test_without_its_own_picture_there_is_no_crop_and_no_distance():
    pictures = Queue(Message(5, 170))
    frames = SameFrame(Queue(Message(4, 130), Message(5, 170)), pictures, Queue(Message(9, 131), Message(10, 170)))

    assert frames.next() == (Message(4, 130), None, None)
    assert frames.next() == (Message(5, 170), Message(5, 170), Message(10, 170))


def test_a_detector_on_the_computer_gets_the_depth_of_the_picture_it_looked_at():
    waiting = Queue(Message(1, 100))
    depth = RecentDepth(waiting)
    depth.keep()
    waiting.waiting.extend([Message(31, 1110), Message(32, 1300)])  # while the detector was thinking

    assert depth.at(timedelta(milliseconds=90)) == Message(1, 100)
    assert depth.at(timedelta(milliseconds=1100)) == Message(31, 1110)
    assert depth.at(timedelta(milliseconds=700)) is None
