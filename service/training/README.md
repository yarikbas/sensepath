# training

Training jobs and the model registry. Knows which datasets are reviewed (from catalog's `DatasetReady`),
queues training jobs for workers, follows their progress and keeps every trained model as a version.

| Endpoint (through the gateway: `/api/training/...`) | What |
|---|---|
| `GET /datasets` | The caller's reviewed datasets (ready to train) |
| `POST /jobs` `{datasetId, epochs?}` | Queue a training (default 100 epochs, 1–300). One active job per dataset (`409 AlreadyTraining`) |
| `GET /jobs`, `GET /jobs/{id}` | Own jobs (admin: all) with status, progress, per-epoch curve, metrics, error |
| `POST /jobs/{id}/cancel` | Stop a queued or running job |
| `GET /models` | Own model versions (admin: all) with metrics |
| `POST /models/{id}/publish`, `…/unpublish` | Admin: make a model available for device packages (`ModelPublished` / `ModelUnpublished`) |

## Flow

```
catalog ──DatasetReady (catalog.dataset-events)──► training: trainable dataset
user ──POST /jobs──► training: job Queued ──IComputeProvider──► TrainingRequested (training.job-requests) ──► ml-worker
ml-worker ──TrainingStarted / TrainingProgress / TrainingSucceeded | TrainingFailed (training.worker-events)──► training
TrainingSucceeded ──► model version N+1 (unpublished) ──admin publishes──► ModelPublished (training.model-events) ──► packager
```

- `IComputeProvider` is the seam for where training runs. The local-worker adapter only writes a Kafka request
  (through the outbox), so any ml-worker that can reach Kafka and storage can take it: the GTX 1050 PC, a pod,
  a rented GPU. Cloud adapters can start a machine first.
- Worker reports are handled through the inbox and are safe to repeat: duplicates are dropped by event id, and
  news about a job that already ended (cancelled, failed, succeeded) changes nothing.
- The worker reads the dataset manifest that catalog writes on approval (`exports/<dataset>/manifest.json`) and
  uploads `model.onnx` (and `model.blob` for OAK) under the job's `artifact_prefix`.

```bash
dotnet test                                      # unit + integration (PostgreSQL in Testcontainers)
dotnet run --project src/SensePath.Training.Api  # needs PostgreSQL, Kafka and identity (Jwt:JwksUrl)
```
