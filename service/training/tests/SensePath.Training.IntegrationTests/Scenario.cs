using System.Net;
using System.Net.Http.Json;
using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Catalog.V1;
using SensePath.Contracts.Common.V1;
using SensePath.Messaging;
using SensePath.Training.Api.Endpoints;
using SensePath.Training.Infrastructure.Persistence;

namespace SensePath.Training.IntegrationTests;

/// <summary>Steps shared by the API tests: events from other services, a reviewed dataset, a started job.</summary>
internal sealed class Scenario(TrainingApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async Task<InboxResult> DeliverAsync(IMessage payload, string aggregateId, string? eventId = null)
    {
        var envelope = new EventEnvelope
        {
            EventId = eventId ?? Guid.NewGuid().ToString(),
            EventType = payload.Descriptor.FullName,
            AggregateId = aggregateId,
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(payload),
        }.ToByteArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var processor = new InboxProcessor<TrainingDb>(
            scope.ServiceProvider.GetRequiredService<TrainingDb>(),
            scope.ServiceProvider,
            scope.ServiceProvider.GetRequiredService<EventHandlerRegistry>(),
            "training",
            TimeProvider.System);
        return await processor.ProcessAsync(envelope, Ct);
    }

    /// <summary>What catalog announces when an admin approves a dataset.</summary>
    public async Task<(HttpClient Owner, Guid DatasetId)> ReadyDatasetAsync(Guid? ownerId = null, params string[] roles)
    {
        var owner = ownerId ?? Guid.NewGuid();
        var dataset = Guid.NewGuid();
        await AnnounceAsync(owner, dataset, $"exports/{dataset}/manifest.json", "uah-100", "uah-500");
        return (factory.CreateClientFor(owner, roles), dataset);
    }

    /// <summary>The dataset is ready, for the first time or again after its owner has changed it.</summary>
    public async Task AnnounceAsync(Guid owner, Guid dataset, string manifestKey, params string[] labels)
    {
        var ready = new DatasetReady
        {
            DatasetId = dataset.ToString(),
            OwnerId = owner.ToString(),
            Name = "Гроші",
            ImageCount = 40,
            AnnotationCount = 90,
            ApprovedAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Bucket = "catalog-images",
            ManifestKey = manifestKey,
        };
        ready.Classes.AddRange(labels.Select(l => new DatasetClass { ClassId = Guid.NewGuid().ToString(), Key = l, Name = l }));
        (await DeliverAsync(ready, dataset.ToString())).ShouldBe(InboxResult.Handled);
    }

    public static async Task<JobResponse> StartAsync(HttpClient owner, Guid dataset, int? epochs = 20)
    {
        var response = await owner.PostAsJsonAsync("/jobs", new StartJobRequest(dataset, epochs), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<JobResponse>(Ct))!;
    }

    public async Task<T> OutboxAsync<T>(string topic, string key)
        where T : IMessage<T>, new() => (await AllOutboxAsync<T>(topic, key)).Last();

    public async Task<List<T>> AllOutboxAsync<T>(string topic, string key)
        where T : IMessage<T>, new()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TrainingDb>();
        var rows = await db.Set<OutboxMessage>().Where(m => m.Topic == topic && m.Key == key).OrderBy(m => m.OccurredAt).ToListAsync(Ct);
        return [.. rows.Select(r => EventEnvelope.Parser.ParseFrom(r.Payload).Payload)
            .Where(p => p.Is(new T().Descriptor))
            .Select(p => p.Unpack<T>())];
    }
}
