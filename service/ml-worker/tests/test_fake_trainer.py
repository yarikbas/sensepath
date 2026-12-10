from sensepath_ml_worker.dataset import PreparedDataset
from sensepath_ml_worker.trainers.fake import FakeTrainer


def test_fake_trainer_reports_each_epoch_and_writes_a_placeholder(tmp_path):
    reports = []
    dataset = PreparedDataset(root=tmp_path, labels=("a",), train_count=1, val_count=1)

    model = FakeTrainer(seconds_per_epoch=0).train(dataset, 3, tmp_path, reports.append)

    assert [r.epoch for r in reports] == [1, 2, 3]
    assert model.onnx_path.read_bytes().startswith(b"not a real model")
    assert 0 <= model.metrics.map50 <= 1
