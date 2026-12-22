# ADR-0008: Plain in-chart infrastructure for the local cluster

Status: accepted (2026-11-30). Refines ADR-0005 for the local environment.

## Context
The local stack must start with one command on a Windows laptop (Docker Desktop + kind) and in CI. Operators (Strimzi, CloudNativePG) and third-party charts add install steps, CRDs and licence/registry churn (Bitnami images moved behind a subscription in 2025; MinIO stopped publishing community images).

## Decision
- The umbrella chart `service/deploy/helm/sensepath` contains small, readable manifests for local infrastructure, each switchable with `<component>.enabled`:
  - PostgreSQL 17 (official image), one database + login + `<service>-db` Secret per service, passwords generated once and kept. A `postgres-setup-<revision>` Job creates missing databases idempotently on every install and upgrade, so adding a service to an existing cluster needs no reset.
  - Kafka 4.x (official `apache/kafka` image), single node, KRaft mode.
  - Valkey (BSD-licensed Redis fork) instead of Redis. *Removed on 2026-12-22: no service used it.*
  - Mailpit as the SMTP server; letters visible at http://localhost:8025.
  - `grafana/otel-lgtm`: OTel Collector + Prometheus + Loki + Tempo + Grafana in one container.
- Every service has its own chart `service/<name>/chart`, built on the library chart `sensepath-lib` (Deployment + Service + probes + OTLP settings).
- The web pod's nginx proxies `/api` to the gateway: one origin, no CORS, one published port. The gateway trusts `X-Forwarded-For` only from the pod network.
- Object storage: SeaweedFS (S3 API, `chrislusf/seaweedfs`), added in M2 with its first user `catalog`, behind `IBlobStorage`. Browsers reach it through the web origin: nginx forwards `/catalog-images/` unchanged (path and Host are part of the S3 signature).
- Tilt uses `helm upgrade --install` (`helm_resource`), not `helm template`, so generated secrets survive redeploys.
- CI runs the whole stack on kind and executes `service/deploy/smoke-test.sh`.

## Consequences
- Local and CI environments are identical, and nothing needs a licence or an account.
- Azure (M5) replaces blocks with managed services or operators through `values-azure.yaml`; services do not change because they only see connection strings and adapters.
- The local infrastructure is not highly available. That is acceptable for development only.
