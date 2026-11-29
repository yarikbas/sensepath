# identity

Accounts, roles and tokens for SensePath (ASP.NET Core Identity, .NET 10). See [ADR-0003](../../docs/adr/0003-own-identity-service.md).

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | — | Create account (role `user`), returns tokens |
| POST | `/auth/login` | — | Email + password → tokens (lockout after 5 failures) |
| POST | `/auth/refresh` | — | Rotate refresh token; reuse of an old token revokes the whole session |
| POST | `/auth/logout` | — | Revoke the session of a refresh token |
| GET | `/users/me` | bearer | Current user profile and roles |
| GET | `/admin/users?search=&page=&pageSize=` | admin, support | Paged user list |
| PUT | `/admin/users/{id}/roles` | admin | Replace roles |
| GET | `/.well-known/jwks.json` | — | Public signing key for other services |
| GET | `/health/live`, `/health/ready` | — | Probes |
| GET | `/openapi/v1.json` | — | OpenAPI document |

Tokens: RS256 JWT access token (15 min) with `sub`, `email`, `name`, `lang`, `role` claims; opaque refresh token (30 days, stored as SHA-256 hash, rotated on every use).

## Structure

```
src/
  SensePath.Identity.Domain          roles, refresh token rules
  SensePath.Identity.Application     AuthService + ports (IUserAccounts, IAccessTokenIssuer, ...)
  SensePath.Identity.Infrastructure  EF Core/PostgreSQL, ASP.NET Core Identity, JWT, migrations
  SensePath.Identity.Api             minimal API endpoints, auth, health, OpenTelemetry
tests/
  SensePath.Identity.UnitTests         domain + application + token tests
  SensePath.Identity.IntegrationTests  full API against PostgreSQL (Testcontainers)
```

## Run

```bash
dotnet test                       # needs Docker for integration tests
dotnet run --project src/SensePath.Identity.Api   # needs PostgreSQL, see appsettings.json
dotnet ef migrations add <Name> -p src/SensePath.Identity.Infrastructure -s src/SensePath.Identity.Api -o Persistence/Migrations
```

Configuration: `ConnectionStrings__IdentityDb`, `Jwt__SigningKeyPem` (required outside Development), `Jwt__Issuer`, `Jwt__Audience`, `OTEL_EXPORTER_OTLP_ENDPOINT`.
