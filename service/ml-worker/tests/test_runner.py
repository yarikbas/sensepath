from pathlib import Path

from helpers import LABELS, jpeg, manifest_bytes

from sensepath_ml_worker.ports import EpochReport, Metrics, TrainedModel
from sensepath_ml_worker.runner import Job, JobRunner

METRICS = Metrics(map50=0.8, map50_95=0.5, precision=0.9, recall=0.7)


class MemoryStorage:
    def __init__(self):
        self.objects: dict[tuple[str, str], bytes] = {}

    def get(self, bucket: str, key: str) -> bytes:
        try:
            return self.objects[(bucket, key)]
        except KeyError:
            raise FileNotFoundError(f"{bucket}/{key}") from None

    def put_file(self, bucket: str, key: str, path: Path, content_type: str) -> None:
        self.objects[(bucket, key)] = path.read_bytes()


class RecordingReporter:
    def __init__(self):
        self.events: list[tuple] = []

    def started(self, job_id, worker):
        self.events.append(("started", job_id, worker))

    def progress(self, job_id, report):
        self.events.append(("progress", job_id, report.epoch, report.map50))

    def succeeded(self, job_id, metrics, onnx_key, blob_key):
        self.events.append(("succeeded", job_id, metrics, onnx_key, blob_key))

    def failed(self, job_id, reason):
        self.events.append(("failed", job_id, reason))


class FakeTrainer:
    """Pretends to train: reports every epoch and writes a small 'model' file."""

    def __init__(self):
        self.seen = None

    def train(self, dataset, epochs, work_dir, on_epoch):
        self.seen = dataset
        for epoch in range(1, epochs + 1):
            on_epoch(EpochReport(epoch=epoch, epochs=epochs, loss=1.0 / epoch, map50=0.1 * epoch))
        onnx = work_dir / "model.onnx"
        onnx.write_bytes(b"onnx-model")
        return TrainedModel(onnx_path=onnx, metrics=METRICS)


class FakeCompiler:
    def __init__(self, fail=False):
        self.fail = fail

    def compile(self, onnx_path, work_dir):
        if self.fail:
            raise RuntimeError("blobconverter is down")
        blob = work_dir / "model.blob"
        blob.write_bytes(b"blob")
        return blob


def setup(tmp_path, compiler=None, cancelled=lambda job_id: False, trainer=None):
    storage = MemoryStorage()
    storage.objects[("catalog-images", "exports/d1/manifest.json")] = manifest_bytes()
    for i in range(5):
        storage.objects[("catalog-images", f"datasets/d1/{i}.clean")] = jpeg()
    reporter = RecordingReporter()
    trainer = trainer or FakeTrainer()
    runner = JobRunner(storage, trainer, compiler, reporter, "training-artifacts", "test-worker", tmp_path, cancelled)
    job = Job("j1", "d1", "catalog-images", "exports/d1/manifest.json", tuple(LABELS), 3, "jobs/j1/")
    return runner, job, storage, reporter, trainer


def test_successful_job_reports_every_step_and_uploads_the_model(tmp_path):
    runner, job, storage, reporter, trainer = setup(tmp_path, compiler=FakeCompiler())

    assert runner.run(job) == "succeeded"

    kinds = [e[0] for e in reporter.events]
    assert kinds == ["started", "progress", "progress", "progress", "succeeded"]
    assert reporter.events[0] == ("started", "j1", "test-worker")
    assert reporter.events[-1] == ("succeeded", "j1", METRICS, "jobs/j1/model.onnx", "jobs/j1/model.blob")
    assert storage.objects[("training-artifacts", "jobs/j1/model.onnx")] == b"onnx-model"
    assert storage.objects[("training-artifacts", "jobs/j1/model.blob")] == b"blob"
    assert b'"uah-500"' in storage.objects[("training-artifacts", "jobs/j1/labels.json")]
    assert trainer.seen.labels == tuple(LABELS)
    assert list(tmp_path.iterdir()) == []  # the job's working folder is cleaned up


def test_model_without_blob_is_still_a_success(tmp_path):
    runner, job, storage, reporter, _ = setup(tmp_path, compiler=FakeCompiler(fail=True))

    assert runner.run(job) == "succeeded"

    assert reporter.events[-1][-1] == ""
    assert ("training-artifacts", "jobs/j1/model.blob") not in storage.objects


def test_missing_manifest_fails_with_a_reason(tmp_path):
    runner, job, storage, reporter, _ = setup(tmp_path)
    del storage.objects[("catalog-images", "exports/d1/manifest.json")]

    assert runner.run(job) == "failed"

    assert reporter.events[-1][0] == "failed"
    assert "manifest.json" in reporter.events[-1][2]


def test_labels_that_differ_from_the_request_fail(tmp_path):
    runner, job, _, reporter, _ = setup(tmp_path)

    assert runner.run(Job(**{**job.__dict__, "labels": ("keys",)})) == "failed"
    assert "labels" in reporter.events[-1][2].lower()


def test_one_photo_is_too_few_and_the_owner_is_told_so(tmp_path):
    runner, job, storage, reporter, trainer = setup(tmp_path)
    for i in range(1, 5):
        del storage.objects[("catalog-images", f"datasets/d1/{i}.clean")]

    assert runner.run(job) == "failed"
    assert reporter.events[-1] == ("failed", "j1", "TooFewPhotos")
    assert trainer.seen is None


def test_job_cancelled_before_start_is_skipped_silently(tmp_path):
    runner, job, _, reporter, _ = setup(tmp_path, cancelled=lambda job_id: True)

    assert runner.run(job) == "cancelled"
    assert reporter.events == []


def test_cancel_during_training_stops_after_the_current_epoch(tmp_path):
    state = {"cancel": False}

    class CancelAfterFirstEpoch(FakeTrainer):
        def train(self, dataset, epochs, work_dir, on_epoch):
            def wrapped(report):
                on_epoch(report)
                state["cancel"] = True

            return super().train(dataset, epochs, work_dir, wrapped)

    runner, job, storage, reporter, _ = setup(tmp_path, cancelled=lambda job_id: state["cancel"], trainer=CancelAfterFirstEpoch())

    assert runner.run(job) == "cancelled"
    assert [e[0] for e in reporter.events] == ["started", "progress"]
    assert ("training-artifacts", "jobs/j1/model.onnx") not in storage.objects


def test_unexpected_error_in_training_becomes_a_failure(tmp_path):
    class Broken(FakeTrainer):
        def train(self, dataset, epochs, work_dir, on_epoch):
            raise RuntimeError("CUDA out of memory")

    runner, job, _, reporter, _ = setup(tmp_path, trainer=Broken())

    assert runner.run(job) == "failed"
    assert reporter.events[-1] == ("failed", "j1", "RuntimeError: CUDA out of memory")
