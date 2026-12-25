import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from sensepath_runtime.adapters import text_reader
from sensepath_runtime.adapters.oak import nv12_to_rgb
from sensepath_runtime.adapters.text_reader import NoReaderError, PageReader

BILL = np.asarray(Image.open(Path(__file__).parent / "pictures" / "bill.jpg").convert("RGB"))
TITLES = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext"


def table(*words: tuple[str, int, float]) -> str:
    return "\n".join([TITLES, *(f"5\t1\t1\t1\t1\t1\t0\t{top}\t10\t20\t{conf}\t{text}" for text, top, conf in words)])


def ink(*marks: tuple[int, int, int, int]):
    """The network's answer: marks (x, y, width, height) in the picture it gets."""

    def find(tensor: np.ndarray) -> np.ndarray:
        assert tensor.dtype == np.float32
        assert tensor.min() >= -1
        assert tensor.max() <= 1
        out = np.zeros((1, 1, *tensor.shape[2:]), np.float32)
        for x, y, w, h in marks:
            out[0, 0, y : y + h, x : x + w] = 0.9
        return out

    return find


PICTURE = np.full((320, 640, 3), 200, np.uint8)


def words(page) -> list[list[str]]:
    return [[word.text for word in row] for row in page.rows]


def test_every_word_goes_to_its_line():
    pages = []

    def recognise(page: np.ndarray) -> str:
        pages.append(page)
        return table(("Вхід", 20, 95), ("через", 25, 92), ("двері", 90, 90), ("", 90, -1))

    picture = PICTURE.copy()
    picture[60:80, 100:300] = 20
    read = PageReader(ink((100, 160, 200, 20), (100, 60, 200, 20)), recognise)(picture)

    assert words(read) == [["Вхід", "через"], ["двері"]]
    assert read.rows[0][0].confidence == 0.95
    assert read.cut == ()
    # Two strips of 48 pixels with margins, dark letters on a light ground.
    assert pages[0].shape[0] == 2 * 72
    assert pages[0][0, 0] == 200


def test_light_letters_on_a_dark_ground_are_turned_around():
    pages = []
    sign = np.full((320, 640, 3), 30, np.uint8)
    sign[165:175, 120:280] = 250
    PageReader(ink((100, 160, 200, 20)), lambda page: pages.append(page) or TITLES)(sign)
    assert pages[0][0, 0] > 200
    assert pages[0][36, pages[0].shape[1] // 2] < 60


def test_a_page_that_makes_no_sense_is_tried_upside_down():
    answers = iter([table(("вхиа", 20, 30)), table(("двері", 20, 90))])
    read = PageReader(ink((100, 160, 200, 20)), lambda _page: next(answers))(PICTURE)
    assert words(read) == [["двері"]]


def test_a_line_that_gives_no_word_is_counted():
    read = PageReader(ink((100, 160, 200, 20), (100, 60, 200, 20)), lambda _page: table(("Вхід", 20, 95)))(PICTURE)
    assert words(read) == [["Вхід"]]
    assert read.unread == 1

    nothing = PageReader(ink((100, 160, 200, 20)), lambda _page: table())(PICTURE)
    assert (nothing.rows, nothing.unread) == ((), 1)


def test_nothing_is_recognised_where_there_is_no_text():
    def never(_page):
        raise AssertionError

    assert PageReader(ink(), never)(PICTURE).rows == ()
    assert PageReader(ink((100, 160, 40, 2)), never)(PICTURE).rows == ()  # a scratch


def test_the_percent_sign_is_not_a_number():
    recognise = lambda _page: table(("2,5", 20, 95), ("96", 20, 94), ("96", 20, 94))  # noqa: E731
    assert words(PageReader(ink((100, 160, 200, 20)), recognise)(PICTURE)) == [["2,5", "%", "96"]]


@pytest.mark.skipif(not shutil.which("tesseract"), reason="needs the Tesseract program")
@pytest.mark.parametrize("turns", [0, 1, 2])
def test_a_photo_of_a_bill_however_it_is_held(turns):
    read = PageReader.open()(np.rot90(BILL, turns).copy())
    assert [" ".join(row) for row in words(read)] == ["Рахунок за електроенергію", "До сплати: 486,20 грн", "Термін: до 20 січня"]


def test_tesseract_works_on_one_core(monkeypatch):
    # Its threads wait for each other in a busy loop: beside a working camera a page took a minute instead of a second.
    started = []

    def run(command, env, **_):
        started.append(env)
        return subprocess.CompletedProcess(command, 0, stdout=b"")

    monkeypatch.setenv("TESSDATA_PREFIX", "somewhere")
    monkeypatch.setattr(text_reader.subprocess, "run", run)
    text_reader.tesseract("tesseract", "ukr")(np.zeros((8, 8), np.uint8))
    assert started[0]["OMP_THREAD_LIMIT"] == "1"
    assert started[0]["TESSDATA_PREFIX"] == "somewhere"


def test_says_what_is_not_installed(monkeypatch):
    monkeypatch.setattr(text_reader.shutil, "which", lambda _name: None)
    monkeypatch.setattr(text_reader, "WINDOWS", Path("nowhere"))
    with pytest.raises(NoReaderError, match="Tesseract is not installed"):
        PageReader.open()


def test_the_full_picture_of_the_oak():
    # Two rows of brightness, then one pair of colours for the four pixels: pure red in BT.601.
    data = np.array([82, 82, 82, 82, 90, 240, 0, 0], np.uint8)
    red = nv12_to_rgb(data, 2, 2)
    assert red.shape == (2, 2, 3)
    assert (abs(red.astype(int) - (255, 0, 0)) <= 2).all()
