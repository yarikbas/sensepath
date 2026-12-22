# support

Support tickets between users and the support team. A user opens a ticket with a subject and a
first message; staff (role `support` or `admin`) see the queue and answer.

| | |
|---|---|
| REST (through the gateway, `/api/support`) | `POST /tickets`, `GET /tickets` (mine), `GET /tickets/{id}`, `POST /tickets/{id}/messages`, `POST /tickets/{id}/close`, `GET /staff/tickets?status=open\|answered\|closed` (staff), `GET /staff/stats` (staff) |
| Consumes | `identity.user-events` (`UserDeleted`: the person's tickets go; their name disappears from answers they gave as staff) |
| Database | `support` (tickets, ticket_messages, inbox) |

## Rules

- A ticket is `open` (waiting for support), `answered` (waiting for the user) or `closed`.
- A staff reply marks it answered; the owner's reply opens it again, even after it was closed.
- Staff cannot write to a closed ticket (`409 TicketClosed`); the owner or staff can close it.
- A user sees only their own tickets; someone else's ticket answers `404`, so ids reveal nothing.
- The queue lists the longest-waiting tickets first.

## Run and test

```bash
dotnet test                                      # unit + integration (PostgreSQL in Testcontainers)
dotnet run --project src/SensePath.Support.Api   # REST on :8080
```
