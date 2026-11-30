# building-blocks/dotnet

Code shared by the C# services. Each service references these projects; later they can be published as NuGet packages when services move to their own repositories.

| Project | What |
|---|---|
| `SensePath.Contracts` | C# types generated at build time from `service/contracts/proto` (Grpc.Tools). The `.proto` files stay the single source of truth. |
| `SensePath.Messaging` | Transactional outbox: `IEventOutbox`, `OutboxMessage` table (`modelBuilder.AddOutbox()`), background relay to Kafka (`IMessagePublisher`, Kafka adapter). |

## Transactional outbox in one picture

```
request ──► service ──► BEGIN
                         ├─ change business tables
                         ├─ outbox.Add(topic, key, event)   (row in outbox_messages)
                        COMMIT
relay (every second) ──► SELECT … FOR UPDATE SKIP LOCKED ──► Kafka ──► mark PublishedAt
```

- An event is published **if and only if** its transaction committed. There are no "ghost" events and no lost ones.
- Delivery is **at least once**: if the relay crashes after Kafka accepted a message but before marking it, the message is sent again. Consumers therefore deduplicate by `event-id` (idempotent consumer, added with the first consumer in M2).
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

## Test

```bash
dotnet test   # starts PostgreSQL and Kafka containers
```
