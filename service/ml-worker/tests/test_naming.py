"""The second model that names what the detector finds: how it learns, travels in the detector's file and is measured."""

import hashlib
import json
from dataclasses import replace
from pathlib import Path

import pytest
from helpers import LABELS

pytest.importorskip("torch", reason="needs `uv sync --extra train`")
pytest.importorskip("yolox")

import numpy as np  # noqa: E402
import onnx  # noqa: E402
import onnxruntime  # noqa: E402
import torch  # noqa: E402
from test_yolox_trainer import squares  # noqa: E402

from sensepath_ml_worker.trainers import naming, yolox_trainer  # noqa: E402
from sensepath_ml_worker.trainers.naming import EYES, HEAD_KEY, Eyes, Head, fit_head, read_head, write_head  # noqa: E402
from sensepath_ml_worker.trainers.yolox_trainer import YoloxTrainer, add_names, evaluate_onnx  # noqa: E402

RED, BLUE = 0, 1


@pytest.fixture(scope="module")
def eyes() -> Eyes:
    return Eyes()


class _SeesColour(torch.nn.Module):
    """A detector that sees one thing wherever the photo is not grey, and takes everything for the first label."""

    def forward(self, images: torch.Tensor) -> torch.Tensor:
        colourful = (images.amax(1) - images.amin(1) > 50).float()[0]
        columns, rows = colourful.amax(0), colourful.amax(1)
        steps = torch.arange(416.0)
        ends = lambda line: ((steps * line).amax(), 415 - ((415 - steps) * line).amax())  # noqa: E731
        (right, left), (bottom, top) = ends(columns), ends(rows)
        box = torch.stack(((left + right) / 16, (top + bottom) / 16, ((right - left) / 8).log(), ((bottom - top) / 8).log()))
        cell = torch.cat((box, torch.tensor([1.0, 0.9, 0.1])))
        return torch.cat((cell[None], torch.zeros(3548, 7)))[None]


@pytest.fixture
def detector(tmp_path) -> Path:
    path = tmp_path / "model.onnx"
    torch.onnx.export(
        _SeesColour(), (torch.zeros(1, 3, 416, 416),), str(path), input_names=["images"], output_names=["output"],
        opset_version=13, dynamo=False,
    )  # fmt: skip
    return path


def test_the_eyes_correct_a_detector_that_takes_one_thing_for_another(tmp_path, detector):
    dataset = squares(30, tmp_path / "data")
    alone = yolox_trainer.evaluate_alone(detector, dataset)
    assert alone.precision < 0.8  # it calls the blue ones red

    together = add_names(detector, dataset, alone)

    assert (together.precision, together.recall) == (1, 1)
    assert evaluate_onnx(detector, dataset) == together


def test_the_head_travels_in_the_detectors_file_which_still_runs(detector, eyes):
    head = Head(tuple(LABELS), np.random.default_rng(0).random((384, 3), np.float32), np.ones(3, np.float32))

    write_head(detector, head, eyes)
    write_head(detector, replace(head, bias=np.zeros(3, np.float32)), eyes)  # replaces the first one

    read = read_head(detector, eyes)
    assert read.labels == tuple(LABELS)
    assert np.array_equal(read.weights, head.weights) and not read.bias.any()
    assert [prop.key for prop in onnx.load(str(detector)).metadata_props] == [HEAD_KEY]
    session = onnxruntime.InferenceSession(str(detector), providers=["CPUExecutionProvider"])
    assert session.run(["output"], {"images": np.zeros((1, 3, 416, 416), np.float32)})[0].shape == (1, 3549, 7)


def test_a_head_for_other_eyes_is_not_used(detector, eyes):
    assert read_head(detector, eyes) is None
    write_head(detector, Head(tuple(LABELS), np.ones((384, 3), np.float32), np.ones(3, np.float32)), eyes)

    other = Eyes()
    other.digest = "0" * 64

    assert read_head(detector, other) is None


def test_a_detector_that_names_better_alone_keeps_its_names(tmp_path, detector):
    dataset = squares(10, tmp_path / "data")
    perfect = replace(yolox_trainer.evaluate_alone(detector, dataset), map50=1.01)

    assert add_names(detector, dataset, perfect) is perfect
    assert not onnx.load(str(detector)).metadata_props


def test_a_failure_does_not_cost_the_trained_model(tmp_path, detector, monkeypatch, caplog):
    dataset = squares(4, tmp_path / "data")
    alone = yolox_trainer.evaluate_alone(detector, dataset)
    monkeypatch.setattr(yolox_trainer, "fit_head", lambda *_: 1 / 0)

    assert add_names(detector, dataset, alone) is alone
    assert "stays without the head" in caplog.text


def test_a_training_ends_with_the_names(tmp_path, monkeypatch):
    named = []
    monkeypatch.setattr(yolox_trainer, "add_names", lambda path, _, metrics: named.append(path) or replace(metrics, map50=0.77))

    trained = YoloxTrainer(device="cpu", batch_size=2).train(squares(4, tmp_path / "data"), 1, tmp_path, lambda _: None)

    assert named == [trained.onnx_path]
    assert trained.metrics.map50 == 0.77


def test_rare_kinds_are_shown_several_times_and_common_ones_not_all(tmp_path, detector, monkeypatch):
    monkeypatch.setattr(naming, "_RARE", 10)
    monkeypatch.setattr(naming, "_EXAMPLES_OF_A_KIND", 12)
    dataset = squares(40, tmp_path / "data")
    truth = json.loads(dataset.train_annotations.read_text())
    blue = [a for a in truth["annotations"] if a["category_id"] == BLUE]
    truth["annotations"] = [a for a in truth["annotations"] if a not in blue[3:]]
    dataset.train_annotations.write_text(json.dumps(truth))
    monkeypatch.setattr(naming, "_PHOTOS_FOR_NOTHING", 0)

    kinds = [kind for _, kind in naming._examples(detector, dataset)]

    assert (kinds.count(RED), kinds.count(BLUE)) == (12, 3 * 4)


@pytest.mark.parametrize(
    ("place", "expected"),
    [((0, 0, 100, 100), 1), ((0, 0, 100, 45), None), ((0, 0, 100, 20), 2), ((200, 200, 300, 300), 2)],
)
def test_a_part_of_a_thing_is_nothing_and_a_good_part_teaches_nothing(place, expected):
    assert naming._what_is_there(place, [((0, 0, 100, 100), 1)], nothing=2) == expected


def test_the_eyes_are_the_model_that_the_packager_ships():
    """A package brings the packager's file; a head made for another one would be left out of every package."""
    packager = Path(__file__).parents[2] / "packager" / "src" / "sensepath_packager" / "models" / "own-things.onnx"
    if not packager.exists():
        pytest.skip("the service is checked out alone")

    assert hashlib.sha256(EYES.read_bytes()).digest() == hashlib.sha256(packager.read_bytes()).digest()


def test_the_same_photos_give_the_same_head(tmp_path, detector, eyes):
    dataset = squares(6, tmp_path / "data")

    first, second = (fit_head(detector, dataset, eyes) for _ in range(2))

    assert np.allclose(first.weights, second.weights, atol=1e-4)
