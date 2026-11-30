# Contributing

## Workflow
1. Branch from `main`: `feat/<scope>-<short>`, `fix/...`, `chore/...`, `docs/...`.
2. Write a failing test, implement, refactor (red → green → refactor).
3. Commit with [Conventional Commits](https://www.conventionalcommits.org/): `feat(identity): add refresh token rotation`. Scope = service or area (`identity`, `gateway`, `web`, `contracts`, `deploy`, `device`, `docs`, `ci`).
4. Open a PR; CI must be green; squash-merge.

## Tests
| Stack | Unit | Integration | Notes |
|---|---|---|---|
| C# (.NET 10) | xUnit + Shouldly + NSubstitute | Testcontainers (PostgreSQL, Kafka, Redis, MinIO) | `WebApplicationFactory` for API tests |
| Python 3.12 | pytest | Testcontainers | |
| Rust | `cargo test` | Testcontainers | |
| Angular | Vitest/Jest + Testing Library | — | |
| End-to-end | Playwright | full local cluster | key user flows |

## Code style
- `.editorconfig` is the source of truth. C#: `dotnet format`; Python: `ruff`; Rust: `rustfmt` + `clippy`; TypeScript: ESLint + Prettier.
- C# services follow Clean Architecture: `Domain`, `Application`, `Infrastructure`, `Api` projects.

## Decisions
Significant decisions are recorded as ADRs in `docs/adr/` (`NNNN-title.md`, status: proposed/accepted/superseded).
