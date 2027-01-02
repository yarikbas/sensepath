import json

import numpy as np
import pytest
from PIL import Image

from sensepath_runtime.adapters.onnx_detector import OnnxDetector
from sensepath_runtime.adapters.photo import PhotoCamera
from sensepath_runtime.ready_boxes import UnknownDetectorError
from sensepath_runtime.yolox import INPUT_SIZE

LABELS = ("keys", "wallet")
CELLS = sum((INPUT_SIZE // stride) ** 2 for stride in (8, 16, 32))


def one_object(cell: tuple[int, int], size: float, label: int, score: float, output: np.ndarray | None = None) -> np.ndarray:
    """What the network says about one square object (``size`` input pixels) centred in a stride 8 cell."""
    output = np.zeros((1, CELLS, 5 + len(LABELS)), dtype=np.float32) if output is None else output
    column, line = cell
    row = output[0, line * (INPUT_SIZE // 8) + column]
    row[:4] = (0.5, 0.5, np.log(size / 8), np.log(size / 8))
    row[4], row[5 + label] = 1.0, score
    return output


def test_the_picture_is_fitted_into_the_square_the_model_was_trained_on():
    seen = []

    def run(tensor):
        seen.append(tensor)
        return np.zeros((1, CELLS, 5 + len(LABELS)), dtype=np.float32)

    red = np.zeros((208, 416, 3), dtype=np.uint8)
    red[..., 0] = 200

    assert OnnxDetector(run, LABELS).detect(red) == []

    tensor = seen[0]
    assert tensor.shape == (1, 3, INPUT_SIZE, INPUT_SIZE)
    assert tensor.dtype == np.float32
    assert tensor[0, :, 0, 0].tolist() == [0, 0, 200]  # BGR
    assert tensor[0, :, 300, 0].tolist() == [114, 114, 114]  # padding below


def test_boxes_come_back_in_pixels_of_the_picture():
    detector = OnnxDetector(lambda _: one_object((10, 10), 40, 1, 0.9), LABELS)

    (label, score, box) = detector.detect(np.zeros((832, 416, 3), dtype=np.uint8))[0]

    # The picture was halved to fit: input pixels 64..104 are 128..208 in the picture.
    assert label == "wallet"
    assert round(score, 3) == 0.9
    assert [round(v) for v in box] == [128, 128, 208, 208]


def test_everything_the_lowest_threshold_of_the_website_lets_through_is_seen():
    detector = OnnxDetector(lambda _: one_object((10, 10), 40, 0, 0.21), LABELS)

    assert [d.label for d in detector.look(np.zeros((INPUT_SIZE, INPUT_SIZE, 3), dtype=np.uint8))] == ["keys"]


def test_cuts_out_the_most_certain_item_of_the_class():
    output = one_object((10, 10), 40, 0, 0.6)
    one_object((30, 30), 80, 0, 0.8, output)
    one_object((40, 10), 40, 1, 0.95, output)
    detector = OnnxDetector(lambda _: output, LABELS)
    image = np.zeros((INPUT_SIZE, INPUT_SIZE, 3), dtype=np.uint8)

    assert detector.cut_out(image, "keys").shape == (80, 80, 3)
    assert detector.cut_out(image, "wallet").shape == (40, 40, 3)
    assert detector.cut_out(image, "phone") is None


def test_a_photo_can_stand_in_for_the_camera(tmp_path):
    path = tmp_path / "table.jpg"
    Image.fromarray(np.full((832, 416, 3), (200, 30, 30), dtype=np.uint8)).save(path)

    (seen,) = PhotoCamera(OnnxDetector(lambda _: one_object((10, 10), 40, 1, 0.9), LABELS), path).latest()

    assert (seen.label, round(seen.confidence, 3), seen.distance_m) == ("wallet", 0.9, None)
    assert round(seen.x, 2) == 0.4  # 168 of 416 pixels
    assert seen.crop.shape == (80, 80, 3)
    assert seen.crop[40, 40, 0] > 150  # RGB


def ready_boxes(run, size: int = 4, places: bool = False) -> OnnxDetector:
    return OnnxDetector.described(run, LABELS, {"sensepath.detector": json.dumps({"kind": "boxes", "size": size})}, places)


def test_a_model_that_says_ready_boxes_gets_the_whole_picture_in_rgb():
    seen = []

    def run(tensor):
        seen.append(tensor)
        return np.zeros((1, 0, 4 + len(LABELS)), dtype=np.float32)

    image = np.zeros((20, 40, 3), dtype=np.uint8)
    image[..., 0] = 200

    assert ready_boxes(run).detect(image) == []

    tensor = seen[-1]
    assert (tensor.shape, tensor.dtype) == ((1, 3, 4, 4), np.float32)
    assert tensor[0, 0].tolist() == [[200.0] * 4] * 4  # stretched: no padding anywhere
    assert tensor[0, 1:].max() == 0


def test_one_thing_with_two_ready_boxes_is_said_once():
    """The transformers were taught to give one box for a thing, but doubtful ones come twice."""

    def row(box: tuple[float, ...], label: int, score: float) -> list[float]:
        return [*box, *(score if i == label else 0.0 for i in range(len(LABELS)))]

    whole, almost, beside = (0.1, 0.1, 0.5, 0.5), (0.12, 0.1, 0.5, 0.52), (0.6, 0.1, 0.9, 0.5)
    output = np.array([[row(almost, 0, 0.4), row(whole, 0, 0.9), row(whole, 1, 0.5), row(beside, 0, 0.6)]], dtype=np.float32)

    found = ready_boxes(lambda _: output).detect(np.zeros((100, 100, 3), dtype=np.uint8))

    assert [(label, round(score, 1)) for label, score, _ in found] == [(LABELS[0], 0.9), (LABELS[0], 0.6), (LABELS[1], 0.5)]


def test_ready_boxes_are_shares_of_the_picture_and_come_back_in_its_pixels():
    output = np.array(
        [[[0.1, 0.2, 0.3, 0.6, 0.1, 0.4], [0.5, 0.5, 1.0, 1.0, 0.9, 0.3], [0, 0, 1, 1, 0.19, 0.1]]], dtype=np.float32
    )
    image = np.zeros((100, 200, 3), dtype=np.uint8)

    first, second = ready_boxes(lambda _: output).detect(image)

    assert (first[0], round(first[1], 3), [round(v) for v in first[2]]) == ("keys", 0.9, [100, 50, 200, 100])
    assert (second[0], round(second[1], 3), [round(v) for v in second[2]]) == ("wallet", 0.4, [20, 20, 60, 60])
    assert round(ready_boxes(lambda _: output).look(image)[1].x, 3) == 0.2
    assert [label for label, _, _ in ready_boxes(lambda _: output, places=True).detect(image)] == ["", ""]


def test_a_model_without_a_description_is_yolox_and_an_unknown_one_is_refused():
    output = one_object((10, 10), 40, 1, 0.9)
    assert OnnxDetector.described(lambda _: output, LABELS, {}).detect(np.zeros((416, 416, 3), dtype=np.uint8))[0][0] == "wallet"
    for text in (
        '{"kind": "something new", "size": 4}',
        '{"kind": "boxes"}',
        '{"kind": "boxes", "size": 0}',
        '{"kind": "boxes", "size": -4}',
        "[]",
        "{",
    ):
        with pytest.raises(UnknownDetectorError):
            OnnxDetector.described(lambda _: output, LABELS, {"sensepath.detector": text})


def test_a_model_made_for_other_classes_is_refused_before_the_camera_starts():
    with pytest.raises(UnknownDetectorError):
        ready_boxes(lambda _: np.zeros((1, 300, 4 + len(LABELS) + 1), dtype=np.float32))
