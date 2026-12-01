# SensePath Service

Web platform for datasets, labeling, model training, device configuration and package delivery. See [../docs/architecture.md](../docs/architecture.md).

| Folder | Stack | Status |
|---|---|---|
| `contracts/` | Protobuf + buf | started |
| `gateway/` | C# .NET 10, YARP | M1 |
| `identity/` | C# .NET 10, ASP.NET Core Identity | M1 |
| `web/` | Angular 22 + Material | M1 |
| `deploy/` | kind, Helm, Tilt, OpenTelemetry, Grafana | M1, see [deploy/README.md](deploy/README.md) |
| `catalog/` | C# | M2 |
| `media/` | Rust | M2 |
| `training/` | C# | M3 |
| `ml-worker/` | Python | M3 |
| `devices/` | C# | M4 |
| `packager/` | Python | M4 |
| `support/` | C# | M5 |
| `billing/` | C# | M5 |
