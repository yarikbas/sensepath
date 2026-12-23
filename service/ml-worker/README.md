# ml-worker

Python worker that turns a reviewed dataset into an object detector for the wearable.

```
training ──TrainingRequested──▶ training.job-requests ──▶ ml-worker ──▶ training.worker-events ──▶ training
                                                             │  ▲
                              catalog-images bucket ─────────┘  └──── training-artifacts bucket
                              (manifest.json + photos)               (model.onnx, model.blob, labels.json)
```

Outside the cluster the same worker talks only to the site ("Connected computer" below). One job at a time:

1. Read `exports/<dataset>/manifest.json` (written by catalog when an admin approves the dataset)
   and check its classes match the job's labels.
2. Download the cleaned photos and write a COCO folder; about 20 % of photos (chosen by a hash of
   their id, so always the same ones) go to validation.
3. Train, sending `TrainingProgress` (loss, validation mAP@0.5) after every epoch.
4. Export ONNX, try to compile an OAK `.blob`, upload both plus `labels.json`, send `TrainingSucceeded`
   with mAP, precision, recall and the counts behind them for every class. Any error becomes
   `TrainingFailed` with the reason.

A cancel stops the job after the current epoch; nothing is uploaded. A job that was cancelled while no worker
ran is dropped without starting. The training service cancels a job itself when the worker is silent for a day.

## Layout

| File | What |
| --- | --- |
| `manifest.py`, `dataset.py` | manifest parsing, validation split, COCO files |
| `runner.py` | one job start to end, through the ports in `ports.py` |
| `events.py` | protobuf envelopes in and out (same `EventEnvelope` as the .NET and Rust services) |
| `kafka.py` | consumer loop (pauses while training), reporter, cancel watcher |
| `s3.py` | storage adapter (SeaweedFS locally, any S3 in the cloud) |
| `site_worker.py` | the same three things (jobs, reports, files) through the site's HTTPS API |
| `trainers/yolox_trainer.py` | YOLOX-Tiny on PyTorch, on an NVIDIA GPU or the CPU |
| `trainers/fake.py` | pretend trainer for the cluster smoke test (writes a placeholder, not a model) |
| `blob.py` | ONNX → OAK `.blob` through Luxonis' blobconverter |
| `evaluate.py` | measures the model of a release and writes `model.json` (see `service/training/starter/`) |
| `metrics.py` | what a model finds and mistakes, per class, at the certainty from which the device speaks (0.5) |

## Settings

| Variable | Default | |
| --- | --- | --- |
| `Site__Url`, `Site__Key` | none | connected computer: work comes from this site; Kafka and storage settings are not needed |
| `Worker__Device` | `auto` | `auto` (the GPU if there is one), `cuda` or `cpu` |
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

The YOLOX tests train for a few seconds on the CPU and need `uv sync --extra train`; without it they are skipped.

## Connected computer

Trains real models on this machine: a PC with an NVIDIA card (Pascal, i.e. GTX 10xx, or newer) or any laptop.

1. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) (`winget install astral-sh.uv`) and clone this repository.
2. On the site open Settings → "Where to train models" → connect a computer. An admin can connect a server for everyone.
3. Run the command the site shows, from the repository root:
   ```powershell
   powershell -ExecutionPolicy Bypass -File service\ml-worker\connect.ps1 -Site https://... -Key ...
   ```
   ```bash
   service/ml-worker/connect.sh https://... KEY
   ```
   The first run downloads PyTorch (a few GB for a GPU). Later run the script without parameters.

Keep the window open. Ctrl+C stops the program; an unfinished training starts over at the next run. Lost connections
are retried. With too little GPU memory the batch is halved until the training fits.

How long it takes: 6-7 seconds per epoch for 48 photos on 4 CPU cores, so 100 epochs are about 11 minutes.

### The site runs on another computer at home

The program accepts `http://` only for `localhost`, because the key must not travel unencrypted. When the site runs on
your laptop (kind) and the GPU PC should train for it, give the laptop a private HTTPS address with
[Tailscale](https://tailscale.com/docs/reference/examples/serve): install it on both computers with the same account and run
`tailscale serve --bg 8080` on the laptop. It prints an address like `https://laptop.<name>.ts.net` that only your own
computers can open; use it for `-Site`. A site on Azure already has HTTPS and needs none of this.

## Cluster

The cluster image (`Dockerfile`) has no PyTorch and runs with `Worker__Trainer=fake`, so the whole
path (approve → train → model in the list) can be checked without a GPU.

## Model format

YOLOX-Tiny, input `images` 1×3×416×416, BGR 0..255 (no normalisation), output `output` = raw head
(not decoded: 3549 anchors × (4 box + 1 objectness + N classes)). Class index = position in
`labels.json`. The device decodes and runs NMS.
