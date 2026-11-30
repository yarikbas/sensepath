# gateway

Single public entry point (YARP reverse proxy, .NET 10). See [ADR-0002](../../docs/adr/0002-communication.md).

- **Routing:** `/api/<service>/...` → the service, with the `/api/<service>` prefix removed. Routes and clusters are configuration (`ReverseProxy` in `appsettings.json`), overridable per environment.
- **Authentication:** validates RS256 JWTs against identity's JWKS (`Jwt:JwksUrl`). Keys are cached for 10 minutes; a token with an unknown key id triggers one refresh and re-validation, so key rotation never causes spurious 401s. Downstream services still validate tokens themselves (defence in depth).
- **Authorization per route:** `anonymous` (login, register, refresh, JWKS) or `authenticated` (everything else). Role checks stay in the services.
- **Rate limiting:** `auth` policy — fixed window per client IP on `/api/identity/auth/*` (`RateLimiting:Auth:PermitLimit`, default 10/min) → `429`.
- **CORS:** only `Cors:AllowedOrigins`.
- **Observability:** OpenTelemetry traces/metrics (OTLP); trace context is propagated to services.
- **Health:** `/health/live`, `/health/ready`.

## Routes

| Public path | Service | Auth |
|---|---|---|
| `/api/identity/auth/*` | identity `/auth/*` | anonymous, rate-limited |
| `/api/identity/.well-known/*` | identity | anonymous |
| `/api/identity/*` | identity | authenticated |

New services add a cluster and routes in configuration only.

## Test

```bash
dotnet test   # starts a fake identity service on a random port; no Docker needed
```
