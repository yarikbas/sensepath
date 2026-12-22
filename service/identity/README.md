# identity

Accounts, roles and tokens for SensePath (ASP.NET Core Identity, .NET 10). See [ADR-0003](../../docs/adr/0003-own-identity-service.md).

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | — | `{email, displayName, preferredLanguage?, roles?}`: create an account without a password (`roles`: `user` and/or `helper`, `user` by default) and email a link → `202`; an address that is already taken gets the same answer and its owner a letter |
| POST | `/auth/set-password` | — | `{userId, token, password}` from the link → tokens (the person is signed in, older sessions end); broken rules → `400 errors.password`; invalid/used/expired link → `400 errors.link` |
| POST | `/auth/send-link` | — | `{email}` → `202` always; a letter only if the account exists (new account, forgotten password, lockout), at most 3 an hour |
| POST | `/auth/login` | — | Email + password → tokens (lockout for 15 minutes after 5 failures); the right password of a blocked account → `403`; anything else → `401` |
| POST | `/auth/refresh` | — | Rotate refresh token; reuse of an old token revokes the whole session |
| POST | `/auth/logout` | — | Revoke the session of a refresh token |
| GET | `/users/me` | bearer | Current user profile and roles |
| PUT | `/users/me/roles` | bearer | `{roles}`: choose `user` and/or `helper` → `204`; staff roles stay as they are; another role → `400 UnknownRole`, no role at all → `400 NoRole`. New tokens carry the change |
| POST | `/users/me/delete` | bearer | `{password}`: delete the account for good → `204`; wrong password → `400 errors.password` (counts towards the lockout); an admin → `400 errors.roles`: hand the role over first |
| GET | `/admin/users?search=&page=&pageSize=` | admin, support | Paged user list; `blocked` tells who is blocked |
| PUT | `/admin/users/{id}/roles` | admin | Replace roles (an admin cannot take the own `admin` role away) |
| PUT, DELETE | `/admin/users/{id}/block` | admin | Block an account, take the block back → `204`; the own account → `400 errors.user` |
| GET | `/.well-known/jwks.json` | — | Public signing key for other services |
| GET | `/health/live`, `/health/ready` | — | Probes |
| GET | `/openapi/v1.json` | — | OpenAPI document |

## Passwords are set only through a letter

1. Registration creates an account without a password and sends a letter (in the person's language, Ukrainian by default) with a link to the web app: `Auth:SetPasswordUrl?userId=…&token=…`. The letter repeats nothing typed at registration.
2. The web page asks for a password and posts it with `userId` + `token` to `/auth/set-password`; the email is now confirmed and the person is signed in.
3. The same link, sent by `/auth/send-link`, replaces a forgotten password and lifts a lockout.

So nobody can take a stranger's address with their own password and wait until the owner opens the letter.

The token is an ASP.NET Core Identity data-protection token, valid for 2 days and single-use (it is bound to the account's security stamp). Data-protection keys live in the `data_protection_keys` table, so any replica can check a link issued by another one. The time of an answer does not tell which addresses exist either: letters are sent in the background (`EmailQueue`) and login always hashes one password.

Letters go through the `IEmailSender` port. Adapter: `EmailQueue`, which sends in the background through `SmtpEmailSender` (MailKit). Locally use **Mailpit** as a fake mail server and read the letters in its web UI:

```bash
docker run -d --name mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit:v1.27   # UI: http://localhost:8025
```

In the cloud, point `Email__SmtpHost`/`Email__SmtpPort`/`Email__Security`/`Email__Username`/`Email__Password` at any SMTP relay (e.g. Azure Communication Services Email); no code changes. If sending fails, the error is logged and the person can ask for the letter again.

Tokens: RS256 JWT access token (15 min) with `sub`, `email`, `name`, `lang`, `role` claims; opaque refresh token (30 days, stored as SHA-256 hash, rotated on every use).

## Blocked accounts

A blocked person cannot sign in, set a new password or get letters. Refresh tokens are revoked, so an open session ends when its access token expires (15 minutes at most). Nothing is deleted, and a wearable keeps working with the package it has: a blind person may depend on it. The block is a field of its own (`BlockedAt`), because a new password lifts the lockout of ASP.NET Core Identity.

## Events

`identity.user-events`, through the transactional outbox: `UserRegistered`, and `UserDeleted` in the same transaction that deletes the account. Every service that holds something about a person deletes it on `UserDeleted`.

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

Configuration: `ConnectionStrings__IdentityDb`, `Jwt__SigningKeyPem` (required outside Development), `DataProtection__CertificatePem` and `DataProtection__KeyPem` (required outside Development: they encrypt the keys of the links in letters, which are kept in the database), `Jwt__Issuer`, `Jwt__Audience`, `Auth__SetPasswordUrl`, `Email__*` (see above), `OTEL_EXPORTER_OTLP_ENDPOINT`.
