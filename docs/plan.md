# SensePath — Work plan to the coursework

Deadline: report for first check **2027-01-03**, demo **week of 2027-01-11**. Five one-week milestones.
Rule to avoid rework: **contracts and foundations first**. Each milestone ends with everything green in CI, deployed to the local cluster, and documented. Features are built test-first.

## M1 — Foundation (30.11 – 06.12)

- Monorepo skeleton, `.gitignore`, `.editorconfig`, Conventional Commits, PR template, ADR-001…ADR-005 (style, communication, auth, storage, deployment).
- `service/contracts`: Protobuf layout, `buf` lint/breaking, code generation for C#, Python, Rust.
- C# service template (Clean Architecture, OpenTelemetry, health checks, outbox + idempotent consumer library, Testcontainers base) — reused by every C# service.
- `identity`: register, login, refresh, roles, JWKS; full tests.
- `gateway`: YARP routing, JWT validation, rate limit.
- `web`: Angular 22 + Material shell, responsive + PWA, i18n (uk), login/register pages, role-based navigation, voice-control foundation (`ISpeechInput`/`ISpeechOutput`, command router), accessibility baseline (NVDA, TalkBack).
- `deploy`: kind cluster, Helm umbrella chart, PostgreSQL, Kafka, SeaweedFS (S3), OTel Collector + Grafana/Prometheus/Loki/Tempo, Tilt.
- CI: GitHub Actions per service with path filters, GHCR images.

**Done when:** a user registers and logs in through the web UI on the local cluster; traces visible in Grafana.

## M2 — Data (07.12 – 13.12)

- `catalog`: object classes, datasets (create, compose from library, import, export), images with pre-signed upload, personal objects with reference photos.
- `media` (Rust): validate, strip EXIF/GPS, face blurring, thumbnails, perceptual-hash duplicates; Kafka in/out.
- Starter class library incl. UAH banknotes (own photos).
- Label Studio deployed in-cluster; `ILabelingTool` adapter: projects, tasks, annotation sync back; admin review flow (approve/reject).
- `web`: dataset pages (tables, filters, sorting, editing), upload, labeling links, review queue.

**Done when:** user builds a dataset, annotator labels it, admin approves, dataset becomes "ready".

## M3 — Training (14.12 – 20.12)

- `training`: job queue, statuses, metrics, model registry, publish/unpublish; `IComputeProvider` with local-worker adapter.
- `ml-worker`: download dataset, train YOLOX-Tiny on GTX 1050, evaluate (mAP), export ONNX → `.blob`, embeddings for personal items, upload artifacts, report progress via Kafka.
- `web`: start training, live progress, metrics charts, model list.

**Done when:** a dataset trains on the GTX 1050 PC and the model appears in the registry with metrics.

## M4 — Packages, config, voice, device (21.12 – 27.12)

- `devices`: versioned config profiles (language, voice, speed, volume, joystick mapping, active classes, personal items), device registry, 6-digit pairing, package requests, delivery log.
- `packager`: build package (manifest, detector `.blob` + ONNX, labels, embeddings, config incl. uncertainty format, direction format, joystick mapping), Ed25519 signature.
- `web`: full voice control for blind users across all their pages, spoken feedback, configuration pages, device pairing, package download (`.zip`).
- `device/agent` + `device/runtime` (Python, laptop + OAK-D S2): pair, download/import package, verify signature, run detector + personal-item matching, speak results (Piper), offline voice commands (Vosk uk), joystick layout (decisions-log §11.8) emulated by keyboard, first-start disclaimer.

**Done when:** a blind user changes config by voice, gets a package, and the laptop with OAK-D S2 finds "my keys" vs "keys".

## M5 — Admin, cloud, report (28.12 – 03.01)

- `billing`: plans, one-time device purchase, monthly subscription with free trial, sponsored subscriptions, contributor discounts (1 cent per labelled upload / verified annotation), LiqPay and Stripe in test mode, payment history, entitlements via gRPC.
- `support`: tickets.
- Admin dashboard: users/roles, statistics with charts (users, datasets, labels, trainings, devices, revenue, contributions), reports for a chosen period with a CSV file.
- Playwright end-to-end tests for the main flows; load sanity check.
- AKS deployment (Azure for Students), managed services where free.
- Explanatory note (Ukrainian, per university guidelines): analysis, analogues, tool choice, ER diagrams, algorithms, UI structure, install guide, user guide, testing, ≥15 sources.

**Done when:** system deployed in Azure, report submitted 2027-01-03.

## Buffer

2027-01-04 … 2027-01-10: fixes after the first review, demo rehearsal.
