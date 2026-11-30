# ADR-0005: Kubernetes everywhere, OpenTelemetry + Grafana

Status: accepted (2026-11-29)

## Decision
- Local: `kind` cluster, Helm umbrella chart, Tilt for inner loop. Cloud: AKS (Azure for Students). Images in GitHub Container Registry.
- Kafka via Strimzi in-cluster by default; Azure Event Hubs (Kafka protocol) or managed PostgreSQL only through configuration when the budget allows.
- OpenTelemetry in every service → Collector → Prometheus, Loki, Tempo → Grafana.

## Consequences
Same deployment model locally and in the cloud; the laptop (32 GB RAM) runs the full stack.
