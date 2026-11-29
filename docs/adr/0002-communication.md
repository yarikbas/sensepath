# ADR-0002: REST at the edge, gRPC inside, Kafka for events

Status: accepted (2026-11-29)

## Decision
- Browser and device → `gateway`: REST/JSON over HTTPS, OpenAPI.
- Service → service request/response: gRPC with Protobuf.
- Domain events: Kafka. Producers use a transactional outbox; consumers are idempotent (processed-message table); failures go to dead-letter topics.
- Protobuf contracts for gRPC and event payloads live in `service/contracts/proto`, checked by `buf lint` and `buf breaking`.
- Large binaries (images, models, packages) move through blob storage with pre-signed URLs, never through gRPC/Kafka.

## Alternatives
REST everywhere (simpler, weaker typing and slower); RabbitMQ (simpler, but Kafka keeps an event log and has a managed Azure option via Event Hubs).

## Consequences
Strong typing across C#, Python and Rust; reliable event delivery; more infrastructure to run (Kafka).
