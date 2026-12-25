"""The detector finds the places, and the second model of the package says what is there."""

import base64
import json
from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest
from helpers import install_package
from test_onnx_detector import CELLS, LABELS, one_object

from sensepath_runtime import cli
from sensepath_runtime.adapters.onnx_detector import OnnxDetector
from sensepath_runtime.adapters.onnx_namer import open_namer
from sensepath_runtime.namer import Head, Namer, NamingCamera, naming_finder
from sensepath_runtime.package import NamerModel, load_current
from sensepath_runtime.personal import read_image
from sensepath_runtime.ports import Detection
from sensepath_runtime.yolox import INPUT_SIZE, propose_yolox

SERVICE = Path(__file__).parents[3] / "service"
STARTER = SERVICE / "training" / "starter"
PHOTO = SERVICE / "catalog" / "starter" / "photos" / "oi-163941f23842464c.jpg"
EYES = SERVICE / "packager" / "src" / "sensepath_packager" / "models" / "own-things.onnx"

KEYS, WALLET, NOTHING = np.eye(3, dtype=np.float32)
HEAD = Head(LABELS, weights=np.eye(3, dtype=np.float32) * 20, bias=np.zeros(3, dtype=np.float32), objectness_power=0.25)


def picture_of(look: np.ndarray) -> np.ndarray:
    return np.full((9, 9, 3), look * 200, dtype=np.uint8)


def by_colour(tensor: np.ndarray) -> np.ndarray:
    """Stands in for the network: each of the 9 patches looks like the colour of the picture."""
    looks = tensor.mean((2, 3))
    looks /= np.maximum(np.linalg.norm(looks, axis=1, keepdims=True), 1e-6)
    return np.repeat(looks[:, None], 9, axis=1)


def place(look: np.ndarray, objectness: float = 1.0, x: float = 0.5) -> Detection:
    return Detection("", objectness, x, 1.2, crop=picture_of(look))


def namer(run=by_colour) -> Namer:
    return Namer(run, 6, HEAD)


def test_every_place_gets_the_name_of_what_is_there():
    found = namer()([place(WALLET, x=0.2), place(KEYS, x=0.8)])

    assert [(d.label, d.x, d.distance_m) for d in found] == [("wallet", 0.2, 1.2), ("keys", 0.8, 1.2)]
    assert all(d.confidence > 0.95 for d in found)
    assert found[1].crop is not None


def test_a_place_with_nothing_of_ours_is_left_out():
    assert namer()([place(NOTHING), place(KEYS)])[0].label == "keys"
    assert len(namer()([place(NOTHING), place(KEYS)])) == 1


def test_a_place_the_detector_doubts_is_less_certain():
    sure, doubtful = namer()([place(KEYS, 0.9), place(KEYS, 0.1, x=0.1)])

    assert sure.confidence > 0.9
    assert doubtful.confidence == pytest.approx(0.1**0.25, abs=0.01)


def test_nothing_to_look_at_needs_no_model():
    def never(_):
        raise AssertionError

    assert namer(never)([]) == []
    assert namer(never)([Detection("", 0.9, 0.5, None)]) == []  # a box outside the picture has no crop


def test_one_picture_is_named_once_however_often_it_is_asked_for():
    calls = []

    def run(tensor):
        calls.append(len(tensor))
        return by_colour(tensor)

    class Camera:
        found = [place(KEYS)]

        def latest(self):
            return list(self.found)

        def picture(self):
            return "picture"

        def close(self):
            self.closed = True

    inner = Camera()
    camera = NamingCamera(inner, namer(run))
    assert camera.latest() == camera.latest()
    assert calls == [1]
    inner.found = [place(WALLET), place(KEYS)]
    assert [d.label for d in camera.latest()] == ["wallet", "keys"]
    assert calls == [1, 2]
    assert camera.picture() == "picture"
    camera.close()
    assert inner.closed


def test_the_own_thing_is_found_on_its_photo_by_the_same_two_models():
    looked = [place(WALLET, 0.9), place(KEYS, 0.2), place(KEYS, 0.8, x=0.3)]
    find = naming_finder(lambda _image: looked, namer())

    assert find(np.zeros((4, 4, 3), np.uint8), "keys") is looked[2].crop
    assert find(np.zeros((4, 4, 3), np.uint8), "bottle") is None


# ---- where to look ----


def test_the_detector_proposes_places_whatever_it_takes_them_for():
    output = one_object((10, 10), 40, 0, 0.01)  # it sees a thing and has no idea which
    one_object((30, 30), 40, 1, 0.9, output)
    output[0, 30 * 52 + 30, 4] = 0.5

    found = propose_yolox(output, INPUT_SIZE)

    assert [(round(objectness, 2), round(x * INPUT_SIZE)) for objectness, x, _ in found] == [(1.0, 84), (0.5, 244)]
    assert [round(v) for v in found[0][2]] == [64, 64, 104, 104]


def test_one_place_is_proposed_once_and_only_the_best_ones():
    output = one_object((10, 10), 60, 0, 1.0)
    one_object((11, 10), 60, 1, 1.0, output)
    assert len(propose_yolox(output, INPUT_SIZE)) == 1

    many = np.zeros((1, CELLS, 5 + len(LABELS)), dtype=np.float32)
    for i in range(20):
        one_object((2 * i, 5), 8, 0, 1.0, many)
        many[0, 5 * 52 + 2 * i, 4] = 0.02 + i / 100
    found = propose_yolox(many, INPUT_SIZE)
    assert len(found) == 12
    assert min(objectness for objectness, *_ in found) > 0.09


def test_a_detector_for_the_namer_gives_places_without_names():
    detector = OnnxDetector(lambda _: one_object((10, 10), 40, 0, 0.01), LABELS, places=True)

    (seen,) = detector.look(np.zeros((INPUT_SIZE, INPUT_SIZE, 3), dtype=np.uint8))

    assert (seen.label, round(seen.confidence, 2)) == ("", 1.0)
    assert seen.crop.shape == (40, 40, 3)


# ---- what the package brings ----


def test_the_head_is_read_from_the_model():
    numbers = {
        name: base64.b64encode(values.astype("<f4")).decode() for name, values in (("weights", HEAD.weights), ("bias", HEAD.bias))
    }
    text = json.dumps({"labels": LABELS, "objectnessPower": 0.25, **numbers})

    head = Head.from_json(text, LABELS)

    assert np.array_equal(head.weights, HEAD.weights) and np.array_equal(head.bias, HEAD.bias)
    assert head.objectness_power == 0.25
    with pytest.raises(ValueError, match="other classes"):
        Head.from_json(text, ("keys", "bottle"))


def test_the_package_names_the_model_that_looks(tmp_path):
    folder = install_package(tmp_path)
    assert load_current(tmp_path).namer is None

    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    manifest["specialists"] = [{"task": "name", "model": "specialists/own-things.onnx", "inputSize": 224}]
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    model = load_current(tmp_path).namer
    assert model.path == folder / "specialists" / "own-things.onnx"
    assert model.input_size == 224


def test_a_broken_model_leaves_the_names_to_the_detector(tmp_path, caplog):
    folder = install_package(tmp_path)
    (folder / "specialists").mkdir()
    (folder / "specialists" / "own-things.onnx").write_bytes(b"half a file")
    package = replace(load_current(tmp_path), namer=NamerModel(folder / "specialists" / "own-things.onnx", 224))

    assert cli._namer(package) is None
    assert "the detector names the things itself" in caplog.text


@pytest.mark.skipif(not STARTER.exists(), reason="the runtime is checked out alone")
def test_the_models_of_the_release_name_the_keys_together():
    labels = tuple(json.loads((STARTER / "model.json").read_text(encoding="utf-8"))["labels"])
    namer = open_namer(NamerModel(EYES, 224), STARTER / "model.onnx", labels)
    detector = OnnxDetector.open(STARTER / "model.onnx", labels, places=True)

    found = namer(detector.look(read_image(PHOTO)))

    # The same int8 model is a little over or under 0.5 on different processors.
    best = max(found, key=lambda d: d.confidence)
    assert (best.label, best.confidence > 0.4) == ("keys", True)
    alone = OnnxDetector.open(STARTER / "model.onnx", labels).look(read_image(PHOTO))
    assert all(d.confidence < 0.3 for d in alone)  # by itself it would say nothing
