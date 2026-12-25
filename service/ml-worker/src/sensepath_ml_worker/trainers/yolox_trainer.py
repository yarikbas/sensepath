"""YOLOX-Tiny detector training (PyTorch), exported to ONNX for the OAK-D.

Why YOLOX-Tiny: anchor-free, Apache-2.0, small enough (5 M parameters, 416x416 input) to run on the
OAK's Myriad X at several frames per second and to train on a GTX 1050 (2-4 GB) or on a laptop's CPU.

The network, the augmentation and the learning-rate schedule are YOLOX's. The loop is ours, because
YOLOX's own ``Trainer`` works only with CUDA: this way the GPU and the CPU run the same code, and
tests can train for real without a GPU.

Needs the ``train`` extra (see README). Imported only when Worker__Trainer=yolox.
"""

from __future__ import annotations

import contextlib
import io
import json
import logging
import math
import random
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

import onnxruntime
import torch
from pycocotools.coco import COCO
from pycocotools.cocoeval import COCOeval
from yolox.exp import Exp
from yolox.utils import ModelEMA, demo_postprocess, load_ckpt, postprocess

from ..dataset import PreparedDataset
from ..metrics import SAME_THING, evaluate
from ..ports import EpochReport, Metrics, TrainedModel
from .naming import Eyes, NamedDetector, find_all, fit_head, read_head, write_head

log = logging.getLogger(__name__)

INPUT_SIZE = (416, 416)
RESIZE_EVERY = 10  # iterations


def pick_device(name: str) -> torch.device:
    """``auto`` takes the GPU when there is one; ``cuda`` insists on it."""
    has_gpu = torch.cuda.is_available()
    if name == "cuda" and not has_gpu:
        raise RuntimeError("Worker__Device is 'cuda' but PyTorch sees no CUDA GPU")
    return torch.device("cuda" if has_gpu and name != "cpu" else "cpu")


class _TinyExp(Exp):
    def __init__(self, dataset: PreparedDataset, epochs: int, multiscale: bool) -> None:
        super().__init__()
        # YOLOX-Tiny sizes.
        self.depth, self.width = 0.33, 0.375
        self.input_size = self.test_size = INPUT_SIZE
        self.mosaic_scale = (0.5, 1.5)
        # Side of the training picture in steps of 32 pixels. The CPU keeps one size: bigger ones are too slow there.
        self.random_size = (10, 20) if multiscale else (13, 13)
        self.enable_mixup = False
        # Doubles are dropped once and the way the device does it: a looser pass first would change the result.
        self.nmsthre = SAME_THING
        # Our data.
        self.num_classes = len(dataset.labels)
        self.data_dir = str(dataset.root)
        self.train_ann, self.val_ann = "train.json", "val.json"
        self.max_epoch = epochs
        self.no_aug_epochs = min(15, max(1, epochs // 5))
        self.warmup_epochs = min(5, max(1, epochs // 10))
        self.data_num_workers = 2


@dataclass(frozen=True)
class _Scores:
    """How the model did on the validation photos."""

    ap50_95: float = 0.0
    ap50: float = 0.0
    ap75: float = 0.0
    #: Average precision at IoU 0.5 of each class, in label order.
    class_ap50: tuple[float, ...] = ()
    predictions: list[dict[str, Any]] = field(default_factory=list)


class YoloxTrainer:
    def __init__(self, pretrained: Path | None = None, device: str = "auto", batch_size: int = 8) -> None:
        self._pretrained = pretrained
        self._device = pick_device(device)
        self._batch = batch_size
        log.info("Training on %s", torch.cuda.get_device_name() if self._device.type == "cuda" else "the CPU")

    def train(
        self, dataset: PreparedDataset, epochs: int, work_dir: Path, on_epoch: Callable[[EpochReport], None]
    ) -> TrainedModel:
        batch = min(self._batch, max(1, dataset.train_count))
        while True:
            try:
                return self._train_once(dataset, epochs, work_dir, on_epoch, batch)
            except torch.OutOfMemoryError:
                if batch == 1:
                    raise
                batch //= 2
                log.warning("Not enough GPU memory; starting over with %d photos at a time", batch)
            torch.cuda.empty_cache()

    def _train_once(
        self, dataset: PreparedDataset, epochs: int, work_dir: Path, on_epoch: Callable[[EpochReport], None], batch: int
    ) -> TrainedModel:
        on_gpu = self._device.type == "cuda"
        exp = _TinyExp(dataset, epochs, multiscale=on_gpu)
        model = exp.get_model().to(self._device)
        optimizer = exp.get_optimizer(batch)
        if self._pretrained:
            # Layers whose shape differs (the class head) keep their fresh weights.
            load_ckpt(model, torch.load(self._pretrained, map_location=self._device, weights_only=True)["model"])

        loader = exp.get_data_loader(batch, is_distributed=False, no_aug=exp.no_aug_epochs >= epochs)
        batches = iter(loader)  # endless
        per_epoch = len(loader)
        schedule = exp.get_lr_scheduler(exp.basic_lr_per_img * batch, per_epoch)
        scaler = torch.amp.GradScaler(self._device.type, enabled=on_gpu)
        average = ModelEMA(model, 0.9998)
        best, best_weights = _Scores(), None

        size, step = INPUT_SIZE, 0
        for epoch in range(epochs):
            if epoch == max(0, epochs - exp.no_aug_epochs):
                # The last epochs see whole photos, not mosaics, and polish the boxes.
                loader.close_mosaic()
                model.head.use_l1 = True

            total = 0.0
            for _ in range(per_epoch):
                photos, targets, *_ = next(batches)
                photos, targets = photos.to(self._device, torch.float32), targets.to(self._device, torch.float32)
                photos, targets = exp.preprocess(photos, targets, size)
                with torch.amp.autocast(self._device.type, enabled=on_gpu, dtype=torch.float16):
                    loss = model(photos, targets)["total_loss"]
                optimizer.zero_grad()
                scaler.scale(loss).backward()
                scaler.step(optimizer)
                scaler.update()
                average.update(model)
                total += loss.item()
                step += 1
                rate = schedule.update_lr(step)
                for group in optimizer.param_groups:
                    group["lr"] = rate
                if step % RESIZE_EVERY == 0:
                    side = 32 * random.randint(*exp.random_size)
                    size = (side, side)

            if not math.isfinite(total):
                raise ValueError("Training diverged: the loss is not a number any more")
            scores = _evaluate(average.ema, exp, dataset, batch, self._device)
            if best_weights is None or scores.ap50_95 >= best.ap50_95:
                best = scores
                best_weights = {name: value.detach().cpu().clone() for name, value in average.ema.state_dict().items()}
            on_epoch(EpochReport(epoch=epoch + 1, epochs=epochs, loss=total / per_epoch, map50=scores.ap50))

        model.load_state_dict(best_weights)
        onnx_path = work_dir / "model.onnx"
        self._export(model.cpu(), onnx_path)
        return TrainedModel(onnx_path, add_names(onnx_path, dataset, _metrics(best, dataset)))

    @staticmethod
    def _export(model: torch.nn.Module, path: Path) -> None:
        """Raw head output (no decoding): the OAK pipeline decodes YOLOX boxes itself."""
        model.eval()
        model.head.decode_in_inference = False
        dummy = torch.zeros(1, 3, *INPUT_SIZE)
        # The older exporter: the new one does not write opset 11, which the OAK compiler needs.
        torch.onnx.export(
            model, (dummy,), str(path), input_names=["images"], output_names=["output"], opset_version=11, dynamo=False
        )


@torch.no_grad()
def _evaluate(
    model: Callable[[torch.Tensor], torch.Tensor], exp: _TinyExp, dataset: PreparedDataset, batch: int, device: torch.device
) -> _Scores:
    if dataset.val_count == 0:
        return _Scores()
    loader = exp.get_eval_loader(batch, is_distributed=False)
    predictions: list[dict[str, Any]] = []
    for photos, _, (heights, widths), ids in loader:
        outputs = model(photos.to(device, torch.float32))
        found = postprocess(outputs, exp.num_classes, exp.test_conf, exp.nmsthre)
        for detections, height, width, photo_id in zip(found, heights, widths, ids, strict=True):
            if detections is None:
                continue
            scale = min(INPUT_SIZE[0] / float(height), INPUT_SIZE[1] / float(width))
            for x1, y1, x2, y2, objectness, class_score, label in detections.cpu().tolist():
                predictions.append(
                    {
                        "image_id": int(photo_id),
                        "category_id": int(label),
                        "bbox": [x1 / scale, y1 / scale, (x2 - x1) / scale, (y2 - y1) / scale],
                        "score": objectness * class_score,
                    }
                )
    return _score(predictions, dataset)


def _score(predictions: list[dict[str, Any]], dataset: PreparedDataset) -> _Scores:
    if not predictions:
        return _Scores()
    with contextlib.redirect_stdout(io.StringIO()):  # pycocotools prints its tables
        truth = COCO(str(dataset.val_annotations))
        result = COCOeval(truth, truth.loadRes(predictions), "bbox")
        result.evaluate()
        result.accumulate()
        result.summarize()
    # Overlap 0.5, every recall step, class, objects of any size, at most 100 boxes on a photo.
    by_class = result.eval["precision"][0, :, :, 0, -1].mean(axis=0)
    # -1 means "nothing to measure", e.g. no boxes on the validation photos.
    ap50_95, ap50, ap75, *class_ap50 = (max(0.0, float(v)) for v in (*result.stats[:3], *by_class))
    return _Scores(ap50_95, ap50, ap75, tuple(class_ap50), predictions)


def _metrics(scores: _Scores, dataset: PreparedDataset) -> Metrics:
    metrics = Metrics(map50=scores.ap50, map50_95=scores.ap50_95, precision=0.0, recall=0.0)
    if dataset.val_count == 0:
        return metrics
    truth = json.loads(dataset.val_annotations.read_text())["annotations"]
    class_ap50 = scores.class_ap50 or (0.0,) * len(dataset.labels)
    result = evaluate(scores.predictions, truth, dataset.labels, dataset.val_count, scores.ap75, class_ap50)
    return replace(metrics, precision=result.precision, recall=result.recall, evaluation=result)


def add_names(model: Path, dataset: PreparedDataset, alone: Metrics) -> Metrics:
    """Gives the exported detector a head for the eyes (``naming.py``) and measures the two together.

    The detector stays as it was when there are no photos to compare them on or when it does better ``alone``.
    """
    if dataset.val_count == 0:
        return alone
    try:
        eyes = Eyes()
        head = fit_head(model, dataset, eyes)
        together = _measure_named(NamedDetector(model, eyes, head), dataset)
        if together.map50 < alone.map50:
            log.info("The detector names things better itself: mAP50 %.3f against %.3f", alone.map50, together.map50)
            return alone
        write_head(model, head, eyes)
    except Exception:  # hours of training must not be lost for what is only an addition
        log.warning("The model stays without the head that names things", exc_info=True)
        return alone
    log.info("Named by the eyes: mAP50 %.3f, by the detector alone %.3f", together.map50, alone.map50)
    return together


def evaluate_onnx(model: Path, dataset: PreparedDataset) -> Metrics:
    """Measures an exported model on the validation photos the same way as a training does."""
    eyes = Eyes()
    head = read_head(model, eyes)
    return _measure_named(NamedDetector(model, eyes, head), dataset) if head else evaluate_alone(model, dataset)


def _measure_named(detector: NamedDetector, dataset: PreparedDataset) -> Metrics:
    return _metrics(_score(find_all(detector, dataset.root / "val2017", dataset.val_annotations), dataset), dataset)


def evaluate_alone(model: Path, dataset: PreparedDataset) -> Metrics:
    """How the detector does when nobody helps it with the names."""
    session = onnxruntime.InferenceSession(str(model), providers=["CPUExecutionProvider"])

    def run(photos: torch.Tensor) -> torch.Tensor:
        (raw,) = session.run(["output"], {"images": photos.numpy()})
        return torch.from_numpy(demo_postprocess(raw, INPUT_SIZE))

    # The exported model takes one photo at a time.
    scores = _evaluate(run, _TinyExp(dataset, epochs=1, multiscale=False), dataset, 1, torch.device("cpu"))
    return _metrics(scores, dataset)
