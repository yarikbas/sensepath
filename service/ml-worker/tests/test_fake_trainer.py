from helpers import LABELS, jpeg, manifest_bytes

from sensepath_ml_worker.dataset import prepare_coco
from sensepath_ml_worker.manifest import parse_manifest
from sensepath_ml_worker.trainers.fake import FakeTrainer


def test_fake_trainer_reports_each_epoch_and_writes_a_placeholder(tmp_path):
    reports = []
    dataset = prepare_coco(parse_manifest(manifest_bytes()), lambda key: jpeg(), tmp_path / "data")

    model = FakeTrainer(seconds_per_epoch=0).train(dataset, 3, tmp_path, reports.append)

    assert [r.epoch for r in reports] == [1, 2, 3]
    assert model.onnx_path.read_bytes().startswith(b"not a real model")
    assert 0 <= model.metrics.map50 <= 1
    assert [c.label for c in model.metrics.evaluation.classes] == LABELS
