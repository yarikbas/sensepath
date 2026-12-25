from datetime import timedelta

import numpy as np

from sensepath_runtime.adapters.oak import distance_m, look_on_computer, to_picture
from sensepath_runtime.adapters.onnx_detector import OnnxDetector
from sensepath_runtime.adapters.same_frame import DEPTH_FRAMES, RecentDepth
from sensepath_runtime.ready_boxes import ReadyBoxes


class PlanarFrame:
    """A colour frame as the camera sends it: all blue, then all green, then all red."""

    def getFrame(self) -> np.ndarray:  # noqa: N802 - DepthAI's name
        return np.stack([np.full((2, 4), value, dtype=np.uint8) for value in (10, 20, 30)])

    def getCvFrame(self) -> np.ndarray:  # noqa: N802 - DepthAI's name
        raise RuntimeError("Function 'getCvFrame' requires 'cv2' module (opencv-python package)")


def test_a_camera_frame_becomes_a_picture_without_opencv():
    picture = to_picture(PlanarFrame())

    assert picture.shape == (2, 4, 3)
    assert picture[0, 0].tolist() == [10, 20, 30]


def test_the_distance_is_taken_from_the_middle_of_the_object():
    depth = np.full((90, 90), 5000, dtype=np.uint16)  # a wall five metres away
    depth[30:60, 30:60] = 1500
    depth[40, 40] = 0  # stereo found nothing here

    assert distance_m(depth, (0, 0, 90, 90)) == 1.5


def test_no_depth_means_no_distance():
    assert distance_m(None, (0, 0, 9, 9)) is None
    assert distance_m(np.zeros((90, 90), dtype=np.uint16), (0, 0, 90, 90)) is None


class Shot:
    """A colour or a depth frame of the camera with the moment it was taken."""

    def __init__(self, frame: np.ndarray, ms: int) -> None:
        self.frame, self.ms = frame, ms

    def getFrame(self) -> np.ndarray:  # noqa: N802 - DepthAI's name
        return self.frame

    def getTimestampDevice(self) -> timedelta:  # noqa: N802 - DepthAI's name
        return timedelta(milliseconds=self.ms)


class DepthQueue:
    def __init__(self, *shots: Shot) -> None:
        self.shots = list(shots)

    def tryGetAll(self) -> list[Shot]:  # noqa: N802 - DepthAI's name
        shots, self.shots = self.shots, []
        return shots


def test_a_detector_on_the_computer_gives_place_distance_and_crop_of_one_moment():
    colours = np.zeros((3, 80, 80), dtype=np.uint8)
    colours[0, 40:, 40:] = 200  # blue in the camera's order
    moved = Shot(np.full((80, 80), 4000, dtype=np.uint16), 900)
    depth = DepthQueue(Shot(np.full((80, 80), 1200, dtype=np.uint16), 100))
    seen = []

    def run(tensor: np.ndarray) -> np.ndarray:
        seen.append(tensor)
        depth.shots.extend([moved] * DEPTH_FRAMES)  # the person walked on while the detector was thinking for long
        return np.array([[[0.5, 0.5, 1.0, 1.0, 0.9]]], dtype=np.float32)

    detector = OnnxDetector(run, ("keys",), ready=ReadyBoxes(size=80))
    (found,) = look_on_computer(detector, Shot(colours, 100), RecentDepth(depth))

    assert (found.label, found.x, found.distance_m) == ("keys", 0.75, 1.2)
    assert found.crop.shape == (40, 40, 3)
    assert found.crop[0, 0].tolist() == [0, 0, 200]  # RGB
    assert seen[0][0, :, 79, 79].tolist() == [0, 0, 200]


def test_depth_that_comes_a_little_later_than_its_picture_is_waited_for():
    depth = DepthQueue()

    def run(_: np.ndarray) -> np.ndarray:
        depth.shots.append(Shot(np.full((80, 80), 1200, dtype=np.uint16), 110))
        return np.array([[[0.5, 0.5, 1.0, 1.0, 0.9]]], dtype=np.float32)

    picture = Shot(np.zeros((3, 80, 80), dtype=np.uint8), 100)
    (found,) = look_on_computer(OnnxDetector(run, ("keys",), ready=ReadyBoxes(size=80)), picture, RecentDepth(depth))

    assert found.distance_m == 1.2
