# identity

Accounts, roles and tokens for SensePath (ASP.NET Core Identity, .NET 10). See [ADR-0003](../../docs/adr/0003-own-identity-service.md).

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | — | `{email, displayName, password, preferredLanguage?}` → `202 {codeId}` and a letter. A new address gets an account (role `user`). An address that is taken gets the same answer and its owner a letter whose words make the typed password the new one. A weak password → `400 errors.registration` for any address |
| POST | `/auth/code` | — | `{email}` → `202 {codeId}` always; a letter for a new password only if the account exists |
| POST | `/auth/code/confirm` | — | `{codeId, code}`: the words of a registration or sign-in letter → tokens; wrong, used, expired or another kind of letter → `400 errors.code` |
| POST | `/auth/set-password` | — | `{codeId, code, password}` → 204 (older sessions end, sign in again); broken rules → `400 errors.password` and the words stay valid; wrong words → `400 errors.code` |
| POST | `/auth/login` | — | Email + password → `202 {codeId}` and a letter; the right password of a blocked account → `403`; anything else → `401`; 5 wrong passwords in 15 minutes from one place → `429` `TooManyAttempts`; no letters left → `429` `LetterLimit` |
| POST | `/auth/login/resend` | — | `{codeId}` → a new letter for the same sign-in or registration and a new id; the old words work until it is sent; `429` `LetterLimit` |
| POST | `/auth/refresh` | — | Rotate refresh token; reuse of an old token revokes the whole session |
| POST | `/auth/logout` | — | Revoke the session of a refresh token |
| GET | `/users/me` | bearer | Current user profile and roles |
| PUT | `/users/me/roles` | bearer | `{roles}`: choose `user` and/or `helper` → `204`; staff roles stay as they are; another role → `400 UnknownRole`, no role at all → `400 NoRole`. New tokens carry the change |
| POST | `/users/me/delete/code` | bearer | → `202 {codeId}` and the letter whose words delete the account |
| POST | `/users/me/delete` | bearer | `{codeId, code}`: delete the account for good → `204`; wrong words → `400 errors.code`; an admin → `400 errors.roles`: hand the role over first |
| PUT, DELETE | `/users/me/annotator-request` | bearer | Ask an admin for the role `annotator`, or take the request back |
| GET | `/admin/users?search=&role=&annotatorRequests=&page=&pageSize=` | admin, support | Paged user list; `blocked` tells who is blocked, `annotatorRequests=true` leaves those who asked to be annotators |
| GET | `/admin/users/names?ids=&ids=` | admin | What these people are called, by id; a deleted account is left out |
| DELETE | `/admin/users/{id}/annotator-request` | admin | Turn the request down; giving the role closes it too |
| GET | `/admin/journal` | admin | What admins did with accounts, newest first; 100 at a time, `?before=` a moment gives older ones |
| PUT | `/admin/users/{id}/roles` | admin | Replace roles (an admin cannot take the own `admin` role away) |
| PUT, DELETE | `/admin/users/{id}/block` | admin | Block an account, take the block back → `204`; the own account → `400 errors.user` |
| GET | `/.well-known/jwks.json` | — | Public signing key for other services |
| GET | `/health/live`, `/health/ready` | — | Probes |
| GET | `/openapi/v1.json` | — | OpenAPI document |

## Signing in with spoken words

1. Registration (`/auth/register`) or signing in (`/auth/login`) sends a letter with three everyday words and **no link**. The words are also in the subject, so a phone reads them out with the notification, and a letter in Ukrainian has a sound file that says them twice (mail programs do not play it by themselves). The file is put together from recordings inside the service (`Email/Voice/uk`, port `IRecordedVoice`), so no speech service sees the words. After a change of the words in `SpokenCode` record them with `service/web/tools/voice/letter.py`; a test finds the missing ones. English has no recordings yet.
2. The browser that asked keeps the `codeId`. The person goes back to it and says (or types) the words; `/auth/code/confirm` takes both. The words alone are worth nothing on another device, so this confirms the device as well as the address.
3. The email is now confirmed and the device stays signed in for 30 days.

The words are valid for 15 minutes (`Auth:CodeLifetime`), once, for 5 attempts; only their hash is stored (`sign_in_codes`). Every word is known by its first 4 letters, so an ending that speech recognition heard wrong does not matter; any other word counts as the closest one of the list, if it is close enough (`SpokenCode`).

Every letter says what its words are for (sign in, finish a registration, set a new password, delete the account) and they work for nothing else. An account gets at most 5 letters an hour for each of: signing in, deleting, and everything a stranger can ask for (registration and a new password). Setting a new password lifts the refusal after wrong passwords and cancels pending codes.

The time of an answer does not tell which addresses exist: letters are sent in the background (`EmailQueue`), an unknown address gets a `codeId` as well, and login always hashes one password.

## Letters about news

`identity` knows the addresses, so it also sends what other services announce (`NewsLetters`, inbox):

| Event | Letter |
|---|---|
| `ConfigurationTrained` (`devices.configuration-events`) | The model of a configuration has learned; a demonstration says that it is one |
| `TicketAnswered` (`support.ticket-events`) | The answer of support as a whole, so nobody has to come to the site only to hear it |

The news is in the subject, the link leads to the page about it (`Site:Url`; without it there is no link), and the language is that of the account. Nothing goes to an address that was not proven, to a blocked account or to one that is gone. An event that comes twice sends one letter. A letter that could not be sent is not sent again: the site tells the same news.

## Sending letters

Letters go through the `IEmailSender` port. Adapter: `EmailQueue`, which sends in the background through `SmtpEmailSender` (MailKit). Locally use **Mailpit** as a fake mail server and read the letters in its web UI:

```bash
docker run -d --name mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit:v1.27   # UI: http://localhost:8025
```

In the cloud, point `Email__SmtpHost`/`Email__SmtpPort`/`Email__Security`/`Email__Username`/`Email__Password` at any SMTP relay (e.g. Azure Communication Services Email); no code changes. If sending fails, the error is logged and the person can ask for the letter again.

Tokens: RS256 JWT access token (15 min) with `sub`, `email`, `name`, `lang`, `role` claims; opaque refresh token (30 days, stored as SHA-256 hash, rotated on every use).

## Blocked accounts

A blocked person cannot sign in, set a new password or get letters. Refresh tokens are revoked, so an open session ends when its access token expires (15 minutes at most). Nothing is deleted, and a wearable keeps working with the package it has: a blind person may depend on it. The block is a field of its own (`BlockedAt`), because a new password lifts the lockout of ASP.NET Core Identity.

## Events

`identity.user-events`, through the transactional outbox: `UserRegistered`, and `UserDeleted` in the same transaction that deletes the account. Every service that holds something about a person deletes it on `UserDeleted`. What it consumes is under "Letters about news".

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

Configuration: `ConnectionStrings__IdentityDb`, `Jwt__SigningKeyPem` (required outside Development), `DataProtection__CertificatePem` and `DataProtection__KeyPem` (required outside Development: they encrypt the ASP.NET Core data-protection keys, which are kept in the database), `Jwt__Issuer`, `Jwt__Audience`, `Auth__CodeLifetime`, `Email__*` (see above), `OTEL_EXPORTER_OTLP_ENDPOINT`.
