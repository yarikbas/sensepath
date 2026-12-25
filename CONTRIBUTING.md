# Contributing

## Workflow
We follow gitflow with two long-lived branches:

| Branch | Holds | Who changes it |
|---|---|---|
| `main` | what is released: images and the cloud deployment are made from it | only a release PR from `dev`, or a hotfix PR; the owner merges |
| `dev` | finished work waiting for the next release | feature PRs |

1. Branch from `dev`: `feat/<scope>-<short>`, `fix/...`, `chore/...`, `docs/...`.
2. Write a failing test, implement, refactor (red → green → refactor).
3. Commit with [Conventional Commits](https://www.conventionalcommits.org/): `feat(identity): add refresh token rotation`. Scope = service or area (`identity`, `gateway`, `web`, `contracts`, `deploy`, `device`, `docs`, `ci`).
4. Open a PR into `dev`. It is merged (with a merge commit) when CI is green and the review comments are answered.
5. After the merge CI runs again on `dev`. If that breaks something, revert the merge first (`git revert -m 1 <merge>` in a PR), then look for the cause.
6. Release: a PR from `dev` into `main` with a merge commit. Never squash it, or the two branches lose their common history. The `upgrade` check must be green: it upgrades a filled `main`.
7. Hotfix: branch from `main`, PR into `main`, then merge `main` back into `dev` straight away.

## Tests
| Stack | Unit | Integration | Notes |
|---|---|---|---|
| C# (.NET 10) | xUnit + Shouldly + NSubstitute | Testcontainers (PostgreSQL, Kafka, Redis, MinIO) | `WebApplicationFactory` for API tests |
| Python 3.12 | pytest | Testcontainers | |
| Rust | `cargo test` | Testcontainers | |
| Angular | Vitest/Jest + Testing Library | — | |
| End-to-end | Playwright | full local cluster | key user flows |
| Load | `service/load-test` | full local cluster | by hand: Actions → `load-test` |

## Code style
- `.editorconfig` is the source of truth. C#: `dotnet format`; Python: `ruff`; Rust: `rustfmt` + `clippy`; TypeScript: ESLint + Prettier.
- C# services follow Clean Architecture: `Domain`, `Application`, `Infrastructure`, `Api` projects.

## Decisions
Significant decisions are recorded as ADRs in `docs/adr/` (`NNNN-title.md`, status: proposed/accepted/superseded).
