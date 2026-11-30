# ADR-0003: Own identity service

Status: accepted (2026-11-29)

## Decision
`identity` is built on ASP.NET Core Identity. It issues short-lived JWT access tokens (RS256) and rotating refresh tokens, exposes JWKS for other services, manages roles (`user`, `helper`, `annotator`, `admin`, `support`), helper links, and device pairing codes.

## Alternatives
Keycloak (the author has used it before; the coursework values own functionality).

## Consequences
More own code and tests around security; full control over device pairing and helper relationships.
