import numpy as np

from sensepath_runtime.adapters.keyboard import gesture_for_key, gestures_from_lines
from sensepath_runtime.yolox import decode_yolox


def test_keyboard_emulates_the_joystick():
    assert gesture_for_key("up", shift=False) == "up"
    assert gesture_for_key("up", shift=True) == "hold-up"
    assert gesture_for_key("enter", shift=False) == "center"
    assert gesture_for_key("enter", shift=True) == "hold-center"
    assert gesture_for_key("tab", shift=False) == "double-center"
    assert gesture_for_key("escape", shift=False) == "long-center"
    assert gesture_for_key("x", shift=False) is None


def test_yolox_raw_output_is_decoded_into_boxes():
    size, strides, classes = 64, (8, 16, 32), 2
    cells = sum((size // s) ** 2 for s in strides)
    raw = np.zeros((1, cells, 5 + classes), dtype=np.float32)  # nothing anywhere
    # One confident object in the stride-8 grid at cell (x=4, y=2): centre (4.5*8, 2.5*8) = (36, 20).
    index = 2 * (size // 8) + 4
    raw[0, index, :4] = [0.5, 0.5, np.log(16 / 8), np.log(8 / 8)]
    raw[0, index, 4] = 1.0
    raw[0, index, 5 + 1] = 0.9

    found = decode_yolox(raw, size, strides, score_threshold=0.3)

    assert len(found) == 1
    label, score, x_center, (x0, y0, x1, y1) = found[0]
    assert label == 1
    assert abs(score - 0.9) < 1e-6
    assert abs(x_center - 36 / size) < 1e-6
    assert (round(x0), round(y0), round(x1), round(y1)) == (28, 16, 44, 24)


def test_yolox_finds_nothing_in_an_empty_room():
    cells = sum((64 // s) ** 2 for s in (8, 16, 32))

    assert decode_yolox(np.zeros((1, cells, 7), dtype=np.float32), 64, (8, 16, 32), score_threshold=0.01) == []


def test_yolox_keeps_one_box_per_object():
    size, strides = 64, (8, 16, 32)
    cells = sum((size // s) ** 2 for s in strides)
    raw = np.zeros((1, cells, 6), dtype=np.float32)
    for index, conf in ((10, 0.9), (11, 0.8)):  # neighbours, same object
        raw[0, index, :4] = [0.5, 0.5, np.log(3), np.log(3)]
        raw[0, index, 4] = conf
        raw[0, index, 5] = 1.0

    assert len(decode_yolox(raw, size, strides, score_threshold=0.3)) == 1


def test_without_a_terminal_each_line_is_a_gesture():
    assert list(gestures_from_lines(["down\n", "center\n", "jump\n", "hold-up"])) == ["down", "center", "hold-up"]
