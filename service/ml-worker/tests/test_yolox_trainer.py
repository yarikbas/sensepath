"""Trains the real detector for a moment on the CPU: the loop is the same one the GPU runs."""

import io
import json
import random

import pytest
from helpers import LABELS
from PIL import Image, ImageDraw

from sensepath_ml_worker.dataset import prepare_coco
from sensepath_ml_worker.manifest import Box, Manifest, ManifestImage

pytest.importorskip("torch", reason="needs `uv sync --extra train`")
pytest.importorskip("yolox")

import numpy as np  # noqa: E402
import onnxruntime  # noqa: E402
import torch  # noqa: E402

from sensepath_ml_worker.ports import Metrics  # noqa: E402
from sensepath_ml_worker.trainers import yolox_trainer  # noqa: E402
from sensepath_ml_worker.trainers.yolox_trainer import YoloxTrainer, evaluate_alone, pick_device  # noqa: E402

COLOURS = {LABELS[0]: (200, 30, 30), LABELS[1]: (30, 60, 200)}


def squares(count: int, root):
    """Grey photos with one coloured square each."""
    rng = random.Random(1)
    photos, images = {}, []
    for n in range(count):
        label = LABELS[n % 2]
        side, x, y = rng.randint(60, 120), rng.randint(0, 190), rng.randint(0, 110)
        photo = Image.new("RGB", (320, 240), (120, 120, 120))
        ImageDraw.Draw(photo).rectangle((x, y, x + side, y + side), fill=COLOURS[label])
        raw = io.BytesIO()
        photo.save(raw, "JPEG")
        photos[f"p{n}"] = raw.getvalue()
        images.append(ManifestImage(f"p{n}", f"p{n}", 320, 240, (Box(label, x / 320, y / 240, side / 320, side / 240),)))
    return prepare_coco(Manifest("d", "Squares", tuple(LABELS), tuple(images)), photos.__getitem__, root)


def test_trains_reports_every_epoch_and_exports_a_working_model(tmp_path):
    reports = []

    trained = YoloxTrainer(device="cpu", batch_size=4).train(squares(10, tmp_path / "data"), 2, tmp_path, reports.append)

    assert [(r.epoch, r.epochs) for r in reports] == [(1, 2), (2, 2)]
    assert all(r.loss > 0 and 0 <= r.map50 <= 1 for r in reports)
    metrics = trained.metrics
    assert all(0 <= v <= 1 for v in (metrics.map50, metrics.map50_95, metrics.precision, metrics.recall))
    assert (metrics.evaluation.photos, [c.label for c in metrics.evaluation.classes]) == (2, LABELS)
    assert sum(c.objects for c in metrics.evaluation.classes) == 2
    session = onnxruntime.InferenceSession(str(trained.onnx_path), providers=["CPUExecutionProvider"])
    assert [i.name for i in session.get_inputs()] == ["images"]
    (output,) = session.run(["output"], {"images": np.zeros((1, 3, 416, 416), np.float32)})
    assert output.shape == (1, 3549, 5 + len(LABELS))


def test_an_exported_model_is_measured_in_the_pixels_of_the_photo(tmp_path, monkeypatch):
    """A model that sees everything must get full marks, whatever the size of the photo."""
    dataset = squares(20, tmp_path / "data")
    boxes = json.loads(dataset.val_annotations.read_text())["annotations"]

    class SeesEverything:
        def __init__(self, *_, **__):
            self.answers = iter(boxes)

        def run(self, _names, _inputs):
            truth = next(self.answers)
            x, y, w, h = (v * 416 / 320 for v in truth["bbox"])
            column, row = int((x + w / 2) // 8), int((y + h / 2) // 8)
            raw = np.zeros((1, 3549, 5 + len(LABELS)), np.float32)
            cell = raw[0, row * 52 + column]
            cell[:5] = (x + w / 2) / 8 - column, (y + h / 2) / 8 - row, np.log(w / 8), np.log(h / 8), 1
            cell[5 + truth["category_id"]] = 0.9
            return [raw]

    monkeypatch.setattr(yolox_trainer.onnxruntime, "InferenceSession", SeesEverything)

    measured = evaluate_alone(tmp_path / "model.onnx", dataset)

    assert (measured.precision, measured.recall) == (1, 1)
    assert measured.map50_95 > 0.95
    assert [c.objects for c in measured.evaluation.classes] == [c.found for c in measured.evaluation.classes]


def test_doubles_are_suppressed_once_the_way_the_device_does_it(tmp_path, monkeypatch):
    """The third box doubles only the second one, which the device drops itself."""
    dataset = squares(2, tmp_path / "data")

    class SeesThreeBoxes:
        def __init__(self, *_, **__):
            pass

        def run(self, _names, _inputs):
            raw = np.zeros((1, 3549, 5 + len(LABELS)), np.float32)
            for shift, score in ((0, 0.9), (30, 0.8), (40, 0.7)):
                cell = raw[0, 20 * 52 + 20 + shift // 10]
                left = 100 + shift
                cell[:5] = (left + 50) / 8 - (20 + shift // 10), 200 / 8 - 20, np.log(100 / 8), np.log(100 / 8), 1
                cell[5] = score
            return [raw]

    monkeypatch.setattr(yolox_trainer.onnxruntime, "InferenceSession", SeesThreeBoxes)

    measured = evaluate_alone(tmp_path / "model.onnx", dataset)

    assert measured.evaluation.classes[0].named == 2 * dataset.val_count


def test_without_validation_photos_there_is_nothing_to_measure(tmp_path):
    trained = YoloxTrainer(device="cpu", batch_size=1).train(squares(1, tmp_path / "data"), 1, tmp_path, lambda report: None)

    assert trained.metrics == Metrics(map50=0, map50_95=0, precision=0, recall=0, evaluation=None)


def test_an_error_from_the_report_stops_training(tmp_path):
    class Cancelled(Exception):
        pass

    def cancel(_report):
        raise Cancelled

    with pytest.raises(Cancelled):
        YoloxTrainer(device="cpu", batch_size=4).train(squares(4, tmp_path / "data"), 50, tmp_path, cancel)


def test_a_small_gpu_gets_a_smaller_batch(tmp_path, monkeypatch):
    tried = []

    def train_once(self, dataset, epochs, work_dir, on_epoch, batch):
        tried.append(batch)
        if batch > 2:
            raise torch.OutOfMemoryError("CUDA out of memory")
        return "model"

    monkeypatch.setattr(YoloxTrainer, "_train_once", train_once)

    assert YoloxTrainer(device="cpu", batch_size=8).train(squares(10, tmp_path), 1, tmp_path, print) == "model"
    assert tried == [8, 4, 2]


def test_auto_uses_the_gpu_only_when_there_is_one(monkeypatch):
    monkeypatch.setattr(yolox_trainer.torch.cuda, "is_available", lambda: False)
    assert pick_device("auto").type == "cpu"
    with pytest.raises(RuntimeError, match="no CUDA GPU"):
        pick_device("cuda")

    monkeypatch.setattr(yolox_trainer.torch.cuda, "is_available", lambda: True)
    assert pick_device("auto").type == "cuda"
    assert pick_device("cpu").type == "cpu"
