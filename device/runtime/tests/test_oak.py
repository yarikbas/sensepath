import numpy as np

from sensepath_runtime.adapters.oak import distance_m, to_picture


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
