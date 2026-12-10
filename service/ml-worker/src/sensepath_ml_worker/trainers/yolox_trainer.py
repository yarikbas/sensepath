"""YOLOX-Tiny detector training (PyTorch, CUDA), exported to ONNX for the OAK-D.

Why YOLOX-Tiny: anchor-free, Apache-2.0, small enough (5 M parameters, 416x416 input) to run on the
OAK's Myriad X at several frames per second and to train on a GTX 1050 (2-4 GB).

Needs the ``train`` extra plus YOLOX itself (see README). Imported only when Worker__Trainer=yolox.
"""

from __future__ import annotations

import json
import logging
from argparse import Namespace
from collections.abc import Callable
from pathlib import Path
from typing import Any

import torch
from yolox.core import Trainer as YoloxTrainer
from yolox.evaluators import COCOEvaluator
from yolox.exp import Exp

from ..dataset import PreparedDataset
from ..metrics import precision_recall
from ..ports import EpochReport, Metrics, TrainedModel

log = logging.getLogger(__name__)

INPUT_SIZE = (416, 416)


class _RecordingEvaluator(COCOEvaluator):
    """Keeps the last validation detections so precision and recall can be computed."""

    last_predictions: list[dict[str, Any]] = []

    def evaluate(self, *args: Any, **kwargs: Any):  # type: ignore[override]
        self.last_predictions = []
        return super().evaluate(*args, **kwargs)

    def convert_to_coco_format(self, outputs, info_imgs, ids):  # type: ignore[override]
        data = super().convert_to_coco_format(outputs, info_imgs, ids)
        self.last_predictions.extend(data)
        return data


class _TinyExp(Exp):
    def __init__(self, dataset: PreparedDataset, epochs: int, output_dir: Path) -> None:
        super().__init__()
        # YOLOX-Tiny sizes.
        self.depth, self.width = 0.33, 0.375
        self.input_size = self.test_size = INPUT_SIZE
        self.mosaic_scale = (0.5, 1.5)
        self.random_size = (10, 20)
        self.enable_mixup = False
        # Our data.
        self.num_classes = len(dataset.labels)
        self.data_dir = str(dataset.root)
        self.train_ann, self.val_ann = "train.json", "val.json"
        self.max_epoch = epochs
        self.no_aug_epochs = min(15, max(1, epochs // 5))
        self.warmup_epochs = min(5, max(1, epochs // 10))
        self.eval_interval = 1  # validate every epoch so the web page can draw the curve
        self.print_interval = 1
        self.data_num_workers = 2
        self.save_history_ckpt = False
        self.output_dir = str(output_dir)
        self.exp_name = "sensepath"

    def get_evaluator(self, batch_size, is_distributed, testdev=False, legacy=False):
        loader = self.get_eval_loader(batch_size, is_distributed, testdev, legacy)
        return _RecordingEvaluator(
            dataloader=loader,
            img_size=self.test_size,
            confthre=self.test_conf,
            nmsthre=self.nmsthre,
            num_classes=self.num_classes,
            testdev=testdev,
        )


class _ReportingTrainer(YoloxTrainer):
    def __init__(self, exp: _TinyExp, args: Namespace, on_epoch: Callable[[EpochReport], None]) -> None:
        super().__init__(exp, args)
        self._on_epoch = on_epoch
        self.last_ap50 = 0.0
        self.last_ap50_95 = 0.0

    def evaluate_and_save_model(self) -> None:
        original = self.exp.eval

        def recording_eval(*a: Any, **kw: Any):
            ap50_95, ap50, summary = original(*a, **kw)
            self.last_ap50_95, self.last_ap50 = float(ap50_95), float(ap50)
            return ap50_95, ap50, summary

        self.exp.eval = recording_eval  # type: ignore[method-assign]
        try:
            super().evaluate_and_save_model()
        finally:
            self.exp.eval = original  # type: ignore[method-assign]

    def after_epoch(self) -> None:
        super().after_epoch()
        loss = self.meter["total_loss"].global_avg if "total_loss" in self.meter else 0.0
        self._on_epoch(EpochReport(epoch=self.epoch + 1, epochs=self.max_epoch, loss=float(loss), map50=self.last_ap50))


class YoloxTrainer:
    def __init__(self, pretrained: Path | None = None, batch_size: int = 8, fp16: bool = True) -> None:
        if not torch.cuda.is_available():
            raise RuntimeError("YOLOX training needs a CUDA GPU; none is visible")
        self._pretrained = pretrained
        self._batch = batch_size
        self._fp16 = fp16

    def train(
        self, dataset: PreparedDataset, epochs: int, work_dir: Path, on_epoch: Callable[[EpochReport], None]
    ) -> TrainedModel:
        exp = _TinyExp(dataset, epochs, work_dir / "yolox")
        args = Namespace(
            experiment_name="sensepath",
            batch_size=min(self._batch, max(1, dataset.train_count)),
            fp16=self._fp16,
            # Start from COCO weights when given: layers whose shape differs (the class head) are skipped.
            ckpt=str(self._pretrained) if self._pretrained else None,
            resume=False,
            start_epoch=None,
            cache=False,
            occupy=False,
            logger="tensorboard",
            opts=[],
        )
        trainer = _ReportingTrainer(exp, args, on_epoch)
        trainer.train()

        best = Path(trainer.file_name) / "best_ckpt.pth"
        model = exp.get_model()
        model.load_state_dict(torch.load(best, map_location="cpu")["model"])
        metrics = self._metrics(trainer, dataset)
        onnx_path = work_dir / "model.onnx"
        self._export(model, onnx_path)
        return TrainedModel(onnx_path=onnx_path, metrics=metrics)

    @staticmethod
    def _metrics(trainer: _ReportingTrainer, dataset: PreparedDataset) -> Metrics:
        truth = json.loads(dataset.val_annotations.read_text())["annotations"]
        predictions = getattr(trainer.evaluator, "last_predictions", [])
        precision, recall = precision_recall(predictions, truth)
        return Metrics(
            map50=float(trainer.last_ap50),
            map50_95=float(trainer.best_ap),
            precision=precision,
            recall=recall,
        )

    @staticmethod
    def _export(model: torch.nn.Module, path: Path) -> None:
        """Raw head output (no decoding): the OAK pipeline decodes YOLOX boxes itself."""
        model.eval()
        model.head.decode_in_inference = False
        dummy = torch.randn(1, 3, *INPUT_SIZE)
        torch.onnx.export(model, dummy, str(path), input_names=["images"], output_names=["output"], opset_version=11)
