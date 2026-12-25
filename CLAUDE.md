# Working on SensePath

Read `docs/architecture.md` and `docs/plan.md` before changing code. Product decisions are logged in `docs/decisions-log.uk.md`.

Rules:
- All code, comments, docs, commit messages and identifiers in **English**. Only user-facing UI text is Ukrainian (via i18n, never hard-coded).
- **TDD**: write a failing test first, make it pass, refactor. No production code without a test that needs it.
- Every external dependency (cloud, storage, broker, GPU provider, labeling tool, speech engine) is accessed through an interface in the domain/application layer with an adapter in infrastructure.
- Services never share a database. Sync calls between services use gRPC; events use Kafka with the transactional outbox; consumers are idempotent.
- Contracts live in `service/contracts/proto`; never break them (`buf breaking` in CI).
- Each service is self-contained under `service/<name>/` (build, tests, Dockerfile, Helm sub-chart).
- Conventional Commits; short-lived branches from `dev`; PRs into `dev` with green CI. `main` changes only by a release PR from `dev`, which the owner merges (`CONTRIBUTING.md`).
- Never commit secrets or anything from `prior-work/`.
