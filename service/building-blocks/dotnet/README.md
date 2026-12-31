# building-blocks/dotnet

Code shared by the C# services. Each service references these projects; later they can be published as NuGet packages when services move to their own repositories.

| Project | What |
|---|---|
| `SensePath.Contracts` | C# types generated at build time from `service/contracts/proto` (Grpc.Tools). The `.proto` files stay the single source of truth. |
| `SensePath.ServiceDefaults` | What every HTTP service needs: OpenTelemetry (`AddServiceDefaults`), `/health/live` + `/health/ready`, access-token validation with identity's JWKS (`AddIdentityJwt`), `User.UserId()`. |
| `SensePath.Messaging` | Transactional outbox: `IEventOutbox`, `OutboxMessage` table (`modelBuilder.AddOutbox()`), background relay to Kafka (`IMessagePublisher`, Kafka adapter). Idempotent consumer: `IHandleEvent<T>`, `InboxMessage` table (`modelBuilder.AddInbox()`), Kafka consumer that commits offsets only after handling. Also `AddPeriodicJob`: background housekeeping every so often. |

## Transactional outbox in one picture

```
request ──► service ──► BEGIN
                         ├─ change business tables
                         ├─ outbox.Add(topic, key, event)   (row in outbox_messages)
                        COMMIT
relay (every second) ──► SELECT … FOR UPDATE SKIP LOCKED ──► Kafka ──► mark PublishedAt
```

- An event is published **if and only if** its transaction committed. There are no "ghost" events and no lost ones.
- Delivery is **at least once**: if the relay crashes after Kafka accepted a message but before marking it, the message is sent again. Consumers therefore deduplicate by `event-id` (the inbox below).
- Events of one aggregate share a Kafka key, so they stay in order. A failed send stops the batch, so later events never overtake it. Only an event the broker refuses for good (too large) is set aside in `dead_letters`.
- Every message carries headers `event-id`, `event-type`, `content-type`, and `traceparent`, so traces continue across Kafka.

## Use in a service

```csharp
// OnModelCreating
builder.AddOutbox();
// DI
services.AddEventOutbox<MyDb>(configuration);   // sections "Outbox" and "Kafka"
services.AddSingleton<MigrationState>();        // the relay starts when your migrator calls MarkCompleted()
// in a use case, inside the same transaction as the change
outbox.Add("catalog.dataset-events", dataset.Id.ToString(), new DatasetReady { ... });
await db.SaveChangesAsync(ct);
```

## Idempotent consumer (inbox) in one picture

```
Kafka ──► consumer ──► BEGIN
                        ├─ (consumer, event-id) already in inbox_messages?  ──► yes: skip
                        ├─ handler changes business tables
                        ├─ insert (consumer, event-id) into inbox_messages
                       COMMIT ──► commit Kafka offset
```

- "Handled" and "remembered as handled" commit together, so a redelivered event is skipped and a failed one leaves no trace and is retried.
- The Kafka offset is committed only after the database commit: a crash in between means redelivery, which the inbox absorbs.
- A failing event is retried in place every `Inbox:RetryDelay`, so later events with the same key never overtake it. While the database or a neighbour is down it waits as long as needed. An event that fails by itself `Inbox:MaxAttempts` times is set aside, see below.
- The handler span is a child of the producer's `traceparent`, so Grafana shows one trace from the HTTP request to the consumer. Register the source with `tracing.AddSource(InboxProcessor.ActivitySourceName)`.

```csharp
// OnModelCreating
builder.AddInbox();
// DI: sections "Inbox" (Consumer, Topics, RetryDelay) and "Kafka"
services.AddEventInbox<CatalogDb>(configuration)
    .Handle<UserRegistered, CreateLibraryForNewUser>();

// Application layer
public sealed class CreateLibraryForNewUser(CatalogDb db) : IHandleEvent<UserRegistered>
{
    public Task HandleAsync(UserRegistered message, EventContext context, CancellationToken ct) { ... }
}
```

## Events that can never succeed

Without a way out, one broken event would stop every event behind it. Such an event is moved to the `dead_letters` table of the service that could not send or handle it, with its bytes and the error, the log gets an error line with its id, and `GET /admin/stats` counts it (`failedEvents`), so the overview of an admin shows that something waits. After fixing the cause, send it again:

```sql
INSERT INTO outbox_messages ("Id", "Topic", "Key", "Payload", "OccurredAt", "Attempts")
SELECT "Id", "Topic", "Key", "Payload", now(), 0 FROM dead_letters WHERE "Id" = '...';
DELETE FROM dead_letters WHERE "Id" = '...';
```

Only the consumer that failed handles it: the others have it in their inbox and skip it. A service without an outbox (billing) has no `outbox_messages`, so insert the row in the database of the service that sent the event.

## Cleaning

Events carry personal data, for example a new user's email address, so nothing stays for ever. Every hour each service deletes sent events after 7 days, and handled ones and dead letters after 30 days. Handled ones stay longer than Kafka keeps the topic, so a repeated event is still recognised.

## Test

```bash
dotnet test   # starts PostgreSQL and Kafka containers
```
