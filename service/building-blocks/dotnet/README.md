# building-blocks/dotnet

Code shared by the C# services. Each service references these projects; later they can be published as NuGet packages when services move to their own repositories.

| Project | What |
|---|---|
| `SensePath.Contracts` | C# types generated at build time from `service/contracts/proto` (Grpc.Tools). The `.proto` files stay the single source of truth. |
| `SensePath.ServiceDefaults` | What every HTTP service needs: OpenTelemetry (`AddServiceDefaults`), `/health/live` + `/health/ready`, access-token validation with identity's JWKS (`AddIdentityJwt`), `User.UserId()`. |
| `SensePath.Messaging` | Transactional outbox: `IEventOutbox`, `OutboxMessage` table (`modelBuilder.AddOutbox()`), background relay to Kafka (`IMessagePublisher`, Kafka adapter). Idempotent consumer: `IHandleEvent<T>`, `InboxMessage` table (`modelBuilder.AddInbox()`), Kafka consumer that commits offsets only after handling. |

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
- Events of one aggregate share a Kafka key, so they stay in order. A failed send stops the batch, so later events never overtake it.
- Every message carries headers `event-id`, `event-type`, `content-type`, and `traceparent`, so traces continue across Kafka.

## Use in a service

```csharp
// OnModelCreating
builder.AddOutbox();
// DI
services.AddEventOutbox<MyDb>(configuration);   // sections "Outbox" and "Kafka"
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
- A failing event is retried in place every `Inbox:RetryDelay`, so later events with the same key never overtake it. A dead-letter topic for events that can never succeed comes when the first real consumer needs it.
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

## Test

```bash
dotnet test   # starts PostgreSQL and Kafka containers
```
