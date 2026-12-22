# ml-worker

Python worker that turns a reviewed dataset into an object detector for the wearable.

```
training ──TrainingRequested──▶ training.job-requests ──▶ ml-worker ──▶ training.worker-events ──▶ training
                                                             │  ▲
                              catalog-images bucket ─────────┘  └──── training-artifacts bucket
                              (manifest.json + photos)               (model.onnx, model.blob, labels.json)
```

One job at a time:

1. Read `exports/<dataset>/manifest.json` (written by catalog when an admin approves the dataset)
   and check its classes match the job's labels.
2. Download the cleaned photos and write a COCO folder; about 20 % of photos (chosen by a hash of
   their id, so always the same ones) go to validation.
3. Train, sending `TrainingProgress` (loss, validation mAP@0.5) after every epoch.
4. Export ONNX, try to compile an OAK `.blob`, upload both plus `labels.json`, send `TrainingSucceeded`
   with mAP@0.5, mAP@0.5:0.95, precision and recall. Any error becomes `TrainingFailed` with the reason.

A cancel (`TrainingCancelled`) stops the job after the current epoch; nothing is uploaded.

## Layout

| File | What |
| --- | --- |
| `manifest.py`, `dataset.py` | manifest parsing, validation split, COCO files |
| `runner.py` | one job start to end, through the ports in `ports.py` |
| `events.py` | protobuf envelopes in and out (same `EventEnvelope` as the .NET and Rust services) |
| `kafka.py` | consumer loop (pauses while training), reporter, cancel watcher |
| `s3.py` | storage adapter (SeaweedFS locally, any S3 in the cloud) |
| `trainers/yolox_trainer.py` | YOLOX-Tiny on PyTorch + CUDA |
| `trainers/fake.py` | pretend trainer for the cluster smoke test (writes a placeholder, not a model) |
| `blob.py` | ONNX → OAK `.blob` through Luxonis' blobconverter |
| `metrics.py` | precision and recall at IoU 0.5, score 0.3 |

## Settings

| Variable | Default | |
| --- | --- | --- |
| `Kafka__BootstrapServers` | required | |
| `Kafka__GroupId` | `ml-worker` | workers in one group share the queue |
| `Storage__ServiceUrl`, `Storage__AccessKey`, `Storage__SecretKey` | required | S3 endpoint and keys |
| `Training__ArtifactBucket` | `training-artifacts` | created if missing |
| `Worker__Name` | host name | shown on the job page |
| `Worker__Trainer` | `yolox` | `yolox` or `fake` |
| `Worker__PretrainedWeights` | none | path to `yolox_tiny.pth` (COCO weights) to start from |
| `Worker__CompileBlob` | `true` | needs the `oak` extra and internet |
| `Worker__WorkDir` | `/tmp/ml-worker` | deleted after each job |

## Run

Tests (the integration ones start Kafka and SeaweedFS in Docker):

```bash
uv sync
uv run pytest                    # all
uv run pytest -m "not integration"
uv run ruff check . && uv run ruff format --check .
```

Real training on the GPU PC (Windows or Linux, CUDA 12 drivers):

```bash
uv sync --extra train --extra oak
# YOLOX imports torch in its setup.py, so it is installed after torch, without build isolation:
uv pip install --no-build-isolation --no-deps "git+https://github.com/Megvii-BaseDetection/YOLOX@0.3.0"
# Optional COCO starting weights (much better results on small datasets):
#   https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.pth
export Kafka__BootstrapServers=localhost:29092 Storage__ServiceUrl=http://localhost:8333 \
       Storage__AccessKey=... Storage__SecretKey=... Worker__Name=local-gtx1050 \
       Worker__PretrainedWeights=$HOME/yolox_tiny.pth
uv run ml-worker
```

The cluster image (`Dockerfile`) has no PyTorch and runs with `Worker__Trainer=fake`, so the whole
path (approve → train → model in the list) can be checked without a GPU.

## Model format

YOLOX-Tiny, input `images` 1×3×416×416, BGR 0..255 (no normalisation), output `output` = raw head
(not decoded: 3549 anchors × (4 box + 1 objectness + N classes)). Class index = position in
`labels.json`. The device decodes and runs NMS.
