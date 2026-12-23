"""The small second model that tells the own thing from another one of the same kind."""

import json

import numpy as np
import pytest
from helpers import install_package
from test_personal import BLUE, RED, add_personal, picture

from sensepath_runtime import cli
from sensepath_runtime.adapters.patch_matcher import PatchMatcher
from sensepath_runtime.package import OwnThingsModel, load_current
from sensepath_runtime.personal import ColorHistogramMatcher, PersonalItems
from sensepath_runtime.ports import Detection

GRID = 4


def brightness_of_patches(tensor: np.ndarray) -> np.ndarray:
    """Stands for the network: a patch is described by how light it is, as a direction on a quarter circle."""
    size = tensor.shape[-1] // GRID
    light = tensor[0].mean(0).reshape(GRID, size, GRID, size).mean((1, 3)).ravel() / 255 * np.pi / 2
    return np.stack([np.cos(light), np.sin(light)], axis=1)[None].astype(np.float32)


def matcher() -> PatchMatcher:
    return PatchMatcher(brightness_of_patches, input_size=16, threshold=0.68, sure_threshold=0.76)


def striped(columns: tuple[int, ...]) -> np.ndarray:
    """A dark thing with light columns, always the same amounts of dark and light."""
    image = np.zeros((40, 40, 3), np.uint8)
    for column in columns:
        image[:, column * 10 : column * 10 + 10] = 255
    return image


def test_the_same_thing_scores_one():
    match = matcher()
    look = match.look(striped((1,)))

    assert match.compare(look, look) == pytest.approx(1, abs=0.05)


def test_a_moved_part_is_found_where_it_is_now():
    match = matcher()
    reference = match.look(striped((1,)))

    assert match.compare(match.look(striped((2,))), reference) == pytest.approx(1, abs=0.05)
    assert match.compare(match.look(np.zeros((40, 40, 3), np.uint8)), reference) < 0.9


def test_the_order_of_the_two_pictures_does_not_matter():
    match = matcher()
    a, b = match.look(striped((1,))), match.look(striped((1, 2, 3)))

    assert match.compare(a, b) == pytest.approx(match.compare(b, a))


def test_the_same_shape_in_another_colour_is_less_alike():
    match = matcher()
    red, blue = np.zeros((40, 40, 3), np.uint8), np.zeros((40, 40, 3), np.uint8)
    red[..., 0] = blue[..., 2] = 200

    assert match.compare(match.look(red), match.look(blue)) < match.compare(match.look(red), match.look(red)) - 0.1


def test_the_model_gets_rgb_of_its_own_size():
    seen = []

    def run(tensor):
        seen.append(tensor)
        return brightness_of_patches(tensor)

    PatchMatcher(run, input_size=16, threshold=0.68, sure_threshold=0.76).look(picture(RED))

    assert seen[0].shape == (1, 3, 16, 16)
    assert seen[0].dtype == np.float32
    assert seen[0][0, :, 0, 0].tolist() == list(RED)


def test_the_limits_come_from_the_matcher(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED])])

    class Half(ColorHistogramMatcher):
        threshold, sure_threshold = 0.4, 0.6

        def compare(self, look, reference):
            return 0.5

    items = PersonalItems.load(load_current(tmp_path).personal_path, Half())
    named = items.identify([Detection("keys", 0.9, 0.5, None, crop=picture(BLUE))])[0]

    assert (named.name, named.surely_own) == ("мої ключі", False)


def with_model(folder, **changes) -> None:
    manifest = json.loads((folder / "manifest.json").read_text())
    entry = {"task": "own-things", "model": "specialists/own-things.onnx", "inputSize": 224, "threshold": 0.6}
    manifest["specialists"] = [{"task": "from-the-future"}, entry | {"sureThreshold": 0.8} | changes]
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def test_the_package_says_which_model_knows_the_own_things(tmp_path):
    folder = install_package(tmp_path)
    assert load_current(tmp_path).own_things is None

    with_model(folder)

    assert load_current(tmp_path).own_things == OwnThingsModel(folder / "specialists/own-things.onnx", 224, 0.6, 0.8)


def test_the_programme_uses_the_model_of_the_package(tmp_path, monkeypatch):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED])])
    opened = []
    monkeypatch.setattr(PatchMatcher, "open", classmethod(lambda cls, model: opened.append(model) or matcher()))

    assert isinstance(cli._matcher(load_current(tmp_path)), ColorHistogramMatcher)
    with_model(folder)

    assert isinstance(cli._matcher(load_current(tmp_path)), PatchMatcher)
    assert [model.path for model in opened] == [folder / "specialists/own-things.onnx"]


def test_without_own_things_the_model_is_not_loaded(tmp_path, monkeypatch):
    with_model(install_package(tmp_path))
    monkeypatch.setattr(PatchMatcher, "open", classmethod(lambda *_: pytest.fail("loaded for nothing")))

    assert isinstance(cli._matcher(load_current(tmp_path)), ColorHistogramMatcher)


@pytest.mark.parametrize("problem", [ImportError("onnxruntime"), RuntimeError("an operation this version does not know")])
def test_a_model_that_does_not_open_leaves_the_colours(tmp_path, monkeypatch, caplog, problem):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED])])
    with_model(folder)

    def refuse(cls, model):
        raise problem

    monkeypatch.setattr(PatchMatcher, "open", classmethod(refuse))

    assert isinstance(cli._matcher(load_current(tmp_path)), ColorHistogramMatcher)
    assert "colours" in caplog.text
