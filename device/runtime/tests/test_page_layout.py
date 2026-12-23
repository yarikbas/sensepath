import numpy as np
import pytest

from sensepath_runtime.page_layout import cut_sides, reading_direction, rows_in_order, upright

RIGHT = np.array([1.0, 0.0])


def line(x: float, y: float, width: float, height: float = 20) -> np.ndarray:
    return np.array([[x, y], [x + width, y], [x + width, y + height], [x, y + height]], dtype=float)


def turned(corners: np.ndarray, degrees: float) -> np.ndarray:
    a = np.radians(degrees)
    return corners @ np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]])


@pytest.mark.parametrize("degrees", [0, 12, -30, 90, 80])
def test_finds_the_direction_of_the_text(degrees):
    # The corners come in any order, and a lone digit has no direction.
    page = [np.roll(turned(line(0, y, 200), degrees), y, axis=0) for y in (0, 41, 82)] + [line(0, 130, 20)]
    along = reading_direction(page)
    assert along == pytest.approx([np.cos(np.radians(degrees)), np.sin(np.radians(degrees))], abs=1e-6)


@pytest.mark.parametrize("degrees", [0, 12, -30, 90, 180, -90])
def test_corners_go_round_from_the_beginning_of_the_line(degrees):
    corners = turned(line(10, 10, 100), degrees)
    direction = turned(RIGHT, degrees)
    for shift in range(4):
        assert upright(np.roll(corners, shift, axis=0), direction) == pytest.approx(corners)


def test_rows_from_top_to_bottom_and_pieces_from_left_to_right():
    page = [line(0, 100, 60), line(75, 3, 50), line(75, 102, 60), line(0, 0, 60)]
    assert rows_in_order(page, RIGHT) == [[3, 1], [0, 2]]


def test_a_receipt_is_read_row_by_row_however_wide_the_gap():
    page = [line(0, 0, 200), line(700, 2, 60), line(0, 40, 250), line(700, 41, 60)]
    assert rows_in_order(page, RIGHT) == [[0, 1], [2, 3]]


def test_columns_one_after_the_other_between_the_titles():
    title, chapter = line(100, 0, 500, 40), line(100, 200, 500, 40)
    left, right = [line(0, y, 300) for y in (60, 90, 120)], [line(400, y, 300) for y in (61, 91, 121)]
    page = [title, *left, *right, chapter, line(0, 260, 300), line(400, 260, 300)]
    assert rows_in_order(page, RIGHT) == [[i] for i in range(10)]


def test_the_order_does_not_depend_on_how_the_page_is_held():
    page = [turned(line(x, y, 60), 180) for x, y in ((0, 0), (75, 0), (0, 40))]
    assert rows_in_order(page, turned(RIGHT, 180)) == [[0, 1], [2]]


def test_text_that_goes_on_outside_the_picture():
    assert cut_sides([line(50, 50, 100)], 640, 480) == ()
    assert cut_sides([line(1, 50, 100), line(500, 460, 139)], 640, 480) == ("left", "right", "below")
    assert cut_sides([line(50, 0, 100)], 640, 480) == ("above",)
    assert cut_sides([], 640, 480) == ()
