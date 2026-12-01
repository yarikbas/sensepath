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

## Generated code

| Language | Where | How |
|---|---|---|
| C# | `service/building-blocks/dotnet/src/SensePath.Contracts` | `Grpc.Tools` at `dotnet build` |
| Python | `service/building-blocks/python/contracts` | `uv run python scripts/generate.py` (committed, CI checks it is fresh) |
| Rust | `service/building-blocks/rust/contracts` | `prost-build` in `build.rs` at `cargo build` |

Every language writes the same `Any` type URL (`type.googleapis.com/<full.name>`), so an event packed by one service unpacks in any other.
