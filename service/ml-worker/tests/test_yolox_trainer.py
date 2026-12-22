"""Trains the real detector for a moment on the CPU: the loop is the same one the GPU runs."""

import io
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

from sensepath_ml_worker.trainers import yolox_trainer  # noqa: E402
from sensepath_ml_worker.trainers.yolox_trainer import YoloxTrainer, pick_device  # noqa: E402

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
    assert all(0 <= v <= 1 for v in vars(trained.metrics).values())
    session = onnxruntime.InferenceSession(str(trained.onnx_path), providers=["CPUExecutionProvider"])
    assert [i.name for i in session.get_inputs()] == ["images"]
    (output,) = session.run(["output"], {"images": np.zeros((1, 3, 416, 416), np.float32)})
    assert output.shape == (1, 3549, 5 + len(LABELS))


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
