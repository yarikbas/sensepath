# ADR-0009: Training computers ask the site for work over HTTPS

Status: accepted (2026-12-22). Refines ADR-0006 (where training runs).

## Context
Models are trained on two kinds of machines outside the cluster: a desktop PC with a GTX 1050 that plays the shared "remote server", and the user's own laptop, chosen in the settings. Until now an outside worker needed direct access to Kafka and to object storage. Opening those to a home network or to the Internet would show every user's photos and events to anyone with the keys, and a worker could not be limited to one user's jobs.

## Decision
- A computer connects like a self-hosted CI runner. The site gives it a secret key once and keeps only the hash. The program on it (`ml-worker` with `Site__Url`) asks `training` for a job every few seconds and gets the photos, sends progress and uploads the model through the same HTTPS address.
- Two places: `RemoteServer` (connected by an admin, takes everyone's jobs) and `OwnComputer` (takes only its owner's jobs). The default is the remote server. Since 2027-01-01 only an admin connects computers and chooses between the two; everyone else sees training as a cloud service and is not told which computer did it.
- Jobs for connected computers wait in training's database (`FOR UPDATE SKIP LOCKED`), not in Kafka. `ml-worker` in the cluster keeps the Kafka path; it gets a remote-server job only when no server computer is connected. On Azure it is switched off, because the cluster could only run its fake trainer.
- The same training loop runs on CUDA and on the CPU, so CI trains for real without a GPU.

## Alternatives
- A second Kafka listener and public S3 keys: less code, but one leaked key opens everything, and it needs open ports.
- A VPN to the cluster: safe, but every user's laptop would have to join it.
- `kubectl port-forward` on the computer: gives a training machine the rights of a cluster administrator.

## Consequences
- The computer needs no open port and works behind a home router; disconnecting it on the site works at once.
- Photos and models pass through `training` (about 20 MB per model), which is fine for a few computers and would need signed storage links for many.
- The program refuses plain `http://` except on the same machine, because the key would travel unencrypted.
