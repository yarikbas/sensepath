# ADR-0001: Service-oriented architecture in a monorepo

Status: accepted (2026-11-29)

## Context
SensePath starts as a coursework project (deadline 2027-01-03) but is meant to grow into a product (ПІС coursework, bachelor thesis, release). One developer works with an AI assistant. Different parts have different natural languages: business APIs (C#), ML (Python), CPU-heavy image processing (Rust).

## Decision
A small set of services (gateway, identity, catalog, media, training, ml-worker, devices, packager, support, billing) plus an Angular web app, all in one monorepo. Each service is self-contained under `service/<name>/` so it can later move to its own repository.

## Alternatives
- Monolith: fastest, but mixes languages poorly and does not reflect the target product.
- Many fine-grained microservices / polyrepo: too much overhead for one developer.

## Consequences
Shared contracts in one place, one CI with path filters, atomic cross-service changes. Requires discipline: no shared databases, no cross-service code imports except generated contracts.
