# ADR-0004: Storage

Status: accepted (2026-11-29)

## Decision
PostgreSQL 17 with one database per service; EF Core in C#. Files in blob storage behind `IBlobStorage` (MinIO locally, Azure Blob Storage in the cloud). Redis for caching, rate limiting and short-lived codes.

## Consequences
Services stay independent; cross-service queries go through APIs or events.
