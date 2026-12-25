"""The small second model that tells the own thing from another one of the same kind."""

import json

import numpy as np
import pytest
from helpers import install_package
from PIL import Image
from test_personal import BLUE, RED, add_personal, picture

from sensepath_runtime import cli
from sensepath_runtime.adapters.patch_matcher import PatchMatcher
from sensepath_runtime.package import OwnThingsModel, StrangersList, load_current
from sensepath_runtime.personal import ColorHistogramMatcher, PersonalItem, PersonalItems, Strangers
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


class Alike:
    """Looks are names; the test says how much two of them are alike."""

    threshold, sure_threshold = 0.7, 0.8

    def __init__(self, **likeness: float) -> None:
        self._likeness = likeness

    def look(self, image):
        return "found"

    def compare(self, look, reference):
        return self._likeness[reference]


def judged(strangers: Strangers | None, **likeness: float) -> Detection:
    items = PersonalItems([PersonalItem("i1", "мої ключі", "keys", ("mine",))], Alike(**likeness), strangers)
    return items.identify([Detection("keys", 0.9, 0.5, None, crop=picture(RED))])[0]


def test_a_thing_that_is_as_much_like_a_strangers_one_is_not_the_own_one():
    strangers = Strangers({"keys": ("a", "b", "c", "d")}, threshold=0.4, sure_threshold=0.5)

    assert judged(strangers, mine=0.75, a=0.8, b=0.8, c=0.8, d=0.1).name is None
    plain = judged(strangers, mine=0.75, a=0.6, b=0.6, c=0.6, d=0.1)
    assert (plain.name, plain.surely_own) == ("мої ключі", False)
    # Only the three most alike strangers count; under the model's own limit alone this one would be missed.
    clear = judged(strangers, mine=0.65, a=0.2, b=0.2, c=0.2, d=0.1)
    assert (clear.name, clear.surely_own) == ("мої ключі", True)


def test_a_kind_without_strangers_keeps_the_limits_of_the_model():
    strangers = Strangers({"phone": ("a",)}, threshold=0.4, sure_threshold=0.5)

    assert judged(strangers, mine=0.65).name is None
    assert judged(strangers, mine=0.75) == judged(None, mine=0.75)
    assert judged(strangers, mine=0.75).name == "мої ключі"


def with_strangers(folder) -> None:
    with_model(folder, strangers={"list": "specialists/strangers/strangers.json", "threshold": 0.4, "sureThreshold": 0.5})
    (folder / "specialists/strangers/keys").mkdir(parents=True)
    Image.fromarray(picture(BLUE)).save(folder / "specialists/strangers/keys/1.jpg")
    listed = [{"classKey": "keys", "photo": "keys/1.jpg", "author": "Olena", "license": "CC BY 2.0"}]
    (folder / "specialists/strangers/strangers.json").write_text(json.dumps(listed))


def test_the_package_brings_the_strangers(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED])])
    with_strangers(folder)
    package = load_current(tmp_path)

    assert package.own_things.strangers == StrangersList(folder / "specialists/strangers/strangers.json", 0.4, 0.5)
    strangers = cli._strangers(package, matcher())
    assert (strangers.threshold, strangers.sure_threshold) == (0.4, 0.5)
    assert {kind: len(looks) for kind, looks in strangers.looks.items()} == {"keys": 1}


def test_colours_alone_do_without_strangers(tmp_path):
    folder = install_package(tmp_path)
    with_strangers(folder)

    assert cli._strangers(load_current(tmp_path), ColorHistogramMatcher()) is None


def test_an_older_package_has_no_strangers(tmp_path):
    with_model(install_package(tmp_path))

    assert cli._strangers(load_current(tmp_path), matcher()) is None
