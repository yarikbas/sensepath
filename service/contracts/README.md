# Contracts

Protobuf definitions shared by all services: gRPC APIs and Kafka event payloads.

- Package naming: `sensepath.<service>.v<major>`.
- Every Kafka message is a `sensepath.common.v1.EventEnvelope` with the event in `payload`.
- Topic naming: `<service>.<aggregate>-events` (e.g. `identity.user-events`).
- Never change field numbers or types; add new fields instead. CI runs `buf lint` and `buf breaking` against `main`.

```bash
npx @bufbuild/buf lint
npx @bufbuild/buf breaking --against '.git#branch=main,subdir=service/contracts'
```
