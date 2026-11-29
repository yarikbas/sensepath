# SensePath

SensePath helps fully blind people get visual and spatial information on their own.

- **`service/`** — web platform: users build or pick datasets, label them, train recognition models for their own objects (including personal items such as "my keys" vs "mom's keys"), edit device configuration (also by voice), and download signed packages for the device. Admin and support tools included.
- **`device/`** — wearable assistant (camera + compute unit + joystick + audio). Works offline and pulls packages from the service.

## Documentation

| Document | Content |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Services, communication, data, security, deployment, conventions |
| [docs/plan.md](docs/plan.md) | Milestones M1–M5 |
| [docs/adr/](docs/adr/) | Architecture decision records |
| [docs/decisions-log.uk.md](docs/decisions-log.uk.md) | Product interview log (Ukrainian) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Workflow, TDD, commits, branches |

## Repository layout

```
docs/                 architecture, plan, ADRs
service/
  contracts/          Protobuf contracts (gRPC + Kafka events)
  <service>/          one self-contained folder per service
  web/                Angular frontend
  deploy/             Helm charts, kind, Tilt, observability
device/
  agent/              pairing + package sync
  runtime/            on-device recognition pipeline
```

Each service folder is self-contained (own build, tests, Dockerfile, Helm sub-chart) so it can move to its own repository later.
