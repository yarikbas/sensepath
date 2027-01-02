# training

Training jobs and the model registry. Knows which datasets are reviewed (from catalog's `DatasetReady`),
queues training jobs for workers, follows their progress and keeps every trained model as a version.

| Endpoint (through the gateway: `/api/training/...`) | What |
|---|---|
| `GET /datasets` | The caller's reviewed datasets (ready to train); an admin also gets the ready-made one |
| `POST /jobs` `{datasetId, epochs?, name?, purpose?}` | Queue a training (default 100 epochs, 1–300) of a model with this name (else the dataset's) and purpose: `General`, `Kitchen`, `Home`, `Yard`, `Shop`. One active job per dataset (`409 AlreadyTraining`) |
| `GET /jobs`, `GET /jobs/{id}` | Own jobs (admin: all) with status, progress, per-epoch curve, metrics, error |
| `POST /jobs/{id}/cancel` | Stop a queued or running job |
| `GET /models` | Own model versions (admin: all) with metrics |
| `GET /models/{id}` | The same with the counts behind the metrics: per class, by certainty, what was taken for what |
| `PUT /models/{id}` `{name, purpose}` | Owner: rename |
| `POST /models/{id}/share` `{author?}`, `…/unshare` | Owner: release the model for everyone, or take it back (`ModelPublished` / `ModelUnpublished`). No admin approves it, the measured quality does: on photos the model did not learn from it has to be right in at least 70 % of what it names and find at least 50 % of what is there (`goodEnough`, else `400 QualityTooLow`). It has to be signed (`400 AuthorRequired`); the name is up to the owner, need not be the one of the account, and leaves this service only while the model is released |
| `POST /models/{id}/unpublish` `{reason}`, `…/publish` | Admin: take any model down or put it back; also how a newly trained ready-made model is released. The same quality is needed, and a model its owner has not shared cannot be published (`NotShared`). The owner sees the reason (`takenDownReason`) and cannot release the model again (`TakenDown`) |
| `GET /admin/journal` | Admin: what admins did with models, newest first; 100 at a time, `?before=` a moment gives older ones |
| `GET /computers`, `POST /computers` `{name, place}`, `DELETE /computers/{id}` | Connected computers. The key is returned once, on creation. Only an admin connects a `RemoteServer` |
| `/computer/jobs/...` | For the program on a connected computer (`Authorization: Computer <key>`): next job, its state, manifest and photos, progress, model files, result |

## Flow

```
catalog ──DatasetReady (catalog.dataset-events)──► training: trainable dataset
user ──POST /jobs──► training: job Queued ──IComputeProvider──► TrainingRequested (training.job-requests) ──► ml-worker
ml-worker ──TrainingStarted / TrainingProgress / TrainingSucceeded | TrainingFailed (training.worker-events)──► training
TrainingSucceeded ──► model version N+1 ──owner releases a good one──► ModelPublished (training.model-events) ──► packager
catalog ──DatasetDeleted──► its trainings stop, their files and models go (ModelUnpublished)
identity ──UserDeleted (identity.user-events)──► the same for everything of that person, and their connected computers
```

- Where a job goes: to the user's own computer if that is chosen in the settings; else to a connected server
  computer; else, when `Compute:ClusterWorkers` is on, to ml-worker in the cluster over Kafka (`IComputeProvider`,
  through the outbox). Without any of them a training is refused (`NoServer`). When the last computer that
  could take waiting jobs is disconnected, they go to the workers of the cluster or fail (`ComputerDisconnected`).
- Connected computers ask for work over HTTPS and never see Kafka or storage keys ([ADR-0009](../../docs/adr/0009-connected-training-computers.md)).
  A computer gets one job at a time and only the photos of that job and the shared ones of the ready-made dataset, which its copies use; after a crash it gets the same job again.
- Worker reports are handled through the inbox and are safe to repeat: duplicates are dropped by event id, and
  news about a job that already ended (cancelled, failed, succeeded) changes nothing.
- A job ends by itself (`Failed`) when no epoch was finished for a day and its computer did not ask for work either
  (`NoSignOfLife`), when nobody took it for a week (`NobodyTookIt`), or when the measured quality cannot be true (`InvalidResult`). The dataset can then be trained again.
- The worker reads the dataset manifest that catalog writes each time the dataset is ready
  (`exports/<dataset>/<version>/manifest.json`) and uploads `model.onnx` (and `model.blob` for OAK) under the job's `artifact_prefix`. A job keeps
  the manifest it was asked for: when the owner changes the dataset meanwhile, the job still gets the classes and photos
  of its own version, except photos that were deleted.
- Deletion removes files first and rows last. While storage is down the event waits. A model that arrives for a
  training that is already gone is deleted at once.

- **The model everyone starts with** comes with the release (`starter/model.onnx`, `starter/model.json`). Once catalog
  announces the ready-made dataset (`DatasetReady.starter`), `StarterModelImport` uploads it, adds a finished
  training and publishes it for everyone. The id follows from the file: the same file is added once, a new one
  becomes the next version. A model for other classes than the dataset has is not added.
- An admin can train the ready-made dataset again; its models are shared from the start, publishing works as usual.

```bash
dotnet test                                      # unit + integration (PostgreSQL in Testcontainers)
dotnet run --project src/SensePath.Training.Api  # needs PostgreSQL, Kafka and identity (Jwt:JwksUrl)
```
