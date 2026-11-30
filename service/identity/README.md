# identity

Accounts, roles and tokens for SensePath (ASP.NET Core Identity, .NET 10). See [ADR-0003](../../docs/adr/0003-own-identity-service.md).

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | — | Create account (role `user`) and email a confirmation link → `202`, no tokens yet |
| POST | `/auth/confirm-email` | — | `{userId, token}` from the link → tokens (the person is signed in); invalid/used/expired → `400` |
| POST | `/auth/resend-confirmation` | — | `{email}` → `202` always; a new letter only if the account exists and is unconfirmed |
| POST | `/auth/login` | — | Email + password → tokens (lockout after 5 failures); unconfirmed email → `403 {code: "EmailNotConfirmed"}` |
| POST | `/auth/refresh` | — | Rotate refresh token; reuse of an old token revokes the whole session |
| POST | `/auth/logout` | — | Revoke the session of a refresh token |
| GET | `/users/me` | bearer | Current user profile and roles |
| GET | `/admin/users?search=&page=&pageSize=` | admin, support | Paged user list |
| PUT | `/admin/users/{id}/roles` | admin | Replace roles |
| GET | `/.well-known/jwks.json` | — | Public signing key for other services |
| GET | `/health/live`, `/health/ready` | — | Probes |
| GET | `/openapi/v1.json` | — | OpenAPI document |

## Email confirmation

1. Registration creates the account and sends a letter (in the person's language, Ukrainian by default) with a link to the web app: `Auth:ConfirmEmailUrl?userId=…&token=…`.
2. The web page posts `userId` + `token` to `/auth/confirm-email`; on success the person is signed in.
3. Until then login answers `403 EmailNotConfirmed` (only after a correct password, so the answer reveals nothing to strangers).

The token is an ASP.NET Core Identity data-protection token, valid for 2 days and single-use (it is bound to the account's security stamp). Data-protection keys live in the `data_protection_keys` table, so any replica can check a link issued by another one.

Letters go through the `IEmailSender` port. Adapter: `SmtpEmailSender` (MailKit). Locally use **Mailpit** as a fake mail server and read the letters in its web UI:

```bash
docker run -d --name mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit:v1.27   # UI: http://localhost:8025
```

In the cloud, point `Email__SmtpHost`/`Email__SmtpPort`/`Email__Security`/`Email__Username`/`Email__Password` at any SMTP relay (e.g. Azure Communication Services Email); no code changes. If sending fails, registration still succeeds and the person can ask for the letter again.

Tokens: RS256 JWT access token (15 min) with `sub`, `email`, `name`, `lang`, `role` claims; opaque refresh token (30 days, stored as SHA-256 hash, rotated on every use).

## Structure

```
src/
  SensePath.Identity.Domain          roles, refresh token rules
  SensePath.Identity.Application     AuthService + ports (IUserAccounts, IAccessTokenIssuer, ...)
  SensePath.Identity.Infrastructure  EF Core/PostgreSQL, ASP.NET Core Identity, JWT, SMTP, migrations
  SensePath.Identity.Api             minimal API endpoints, auth, health, OpenTelemetry
tests/
  SensePath.Identity.UnitTests         domain + application + token tests
  SensePath.Identity.IntegrationTests  full API against PostgreSQL + SMTP adapter against Mailpit (Testcontainers)
```

## Run

```bash
dotnet test                       # needs Docker for integration tests
dotnet run --project src/SensePath.Identity.Api   # needs PostgreSQL, see appsettings.json
dotnet ef migrations add <Name> -p src/SensePath.Identity.Infrastructure -s src/SensePath.Identity.Api -o Persistence/Migrations
```

Configuration: `ConnectionStrings__IdentityDb`, `Jwt__SigningKeyPem` (required outside Development), `Jwt__Issuer`, `Jwt__Audience`, `Auth__ConfirmEmailUrl`, `Email__*` (see above), `OTEL_EXPORTER_OTLP_ENDPOINT`.
