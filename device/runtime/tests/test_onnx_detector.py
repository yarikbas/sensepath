import numpy as np
from PIL import Image

from sensepath_runtime.adapters.onnx_detector import OnnxDetector
from sensepath_runtime.adapters.photo import PhotoCamera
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
