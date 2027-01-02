# support

Support tickets between users and the support team. A user opens a ticket with a subject and a
first message; staff (role `support` or `admin`) see the queue and answer.

| Endpoint (through the gateway, `/api/support`) | Who | What |
|---|---|---|
| `POST /tickets` `{subject, text, urgent?}`, `GET /tickets` | user, helper, annotator | Ask; own tickets |
| `GET /tickets/{id}`, `POST /tickets/{id}/messages` `{text}`, `POST /tickets/{id}/close` | owner, support; an admin who was asked | The conversation. `staff` in the answer is only for the team: who holds the ticket, whether an admin was asked, earlier tickets of the person |
| `POST /tickets/{id}/helped` `{helped}` | owner | One question after the ticket is closed (`409 TicketNotClosed` before) |
| `PUT`, `GET /tickets/{id}/messages/{messageId}/recording` | author; whoever reads the ticket | The sound of a spoken message: webm, ogg or mp4, up to 2 MB, kept in the database |
| `GET /questions?language=` | signed in | Frequent questions |
| `GET /staff/tickets` | support | What waits: urgent first, then the longest-waiting |
| `GET /staff/tickets/history?everybody=&search=&page=` | support | Answered and closed: own ones, or everybody's |
| `POST /staff/tickets/{id}/take`, `…/hand-over` `{to}`, `…/urgent` `{urgent}` | support | Take a ticket, give it to a colleague (`null`: back to everybody), mark it urgent |
| `POST /staff/tickets/{id}/ask-admin` `{text}` | support | Ask an admin: from then on admins see this ticket |
| `GET /staff/tickets/for-admin` | admin | The tickets support asked about |
| `POST /staff/tickets/{id}/notes` `{text}` | support, admin | A note the owner does not see; from an admin it is the answer to support |
| `GET /staff/colleagues` | support | To whom a ticket can be given |
| `POST /staff/questions`, `PUT`, `DELETE /staff/questions/{id}`; the same for `/staff/quick-replies` | support, admin | Frequent questions for everybody, ready replies for the team |
| `GET /staff/stats` | support, admin | Counters |

Consumes `identity.user-events` (`UserDeleted`: the person's tickets go; their name disappears from answers they gave as
staff, and what they held is free again). Emits `TicketAnswered` on `support.ticket-events` through the outbox each time the
team writes to the person, and `identity` sends it as a letter; notes and questions to an admin are never announced. Database
`support`.

## Rules

- A ticket is `open` (waiting for support), `answered` (waiting for the user) or `closed`.
- A staff reply marks it answered; the owner's reply opens it again, even after it was closed.
- Staff cannot write to a closed ticket (`409 TicketClosed`); the owner or support can close it.
- One person of the team holds a ticket: who takes it or answers it first. The others get `409 TicketTaken`, also when two
  press at the same moment (row version). If it waits for support longer than a day, anybody may take it over.
- Colleagues are those who opened the list in the last 30 days. Roles live in identity, and this service does not ask for them.
- A user sees only their own tickets; someone else's ticket answers `404`, so ids reveal nothing. An admin gets `404` too
  until support asks them.
- The first frequent questions come with a migration (`Starter/questions.json`); after that they live only in the database.

## Run and test

```bash
dotnet test                                      # unit + integration (PostgreSQL in Testcontainers)
dotnet run --project src/SensePath.Support.Api   # REST on :8080
```
