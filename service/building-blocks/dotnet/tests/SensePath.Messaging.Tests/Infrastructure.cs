using System.Collections.Concurrent;
using Microsoft.EntityFrameworkCore;
using Testcontainers.Kafka;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(SensePath.Messaging.Tests.Containers))]

namespace SensePath.Messaging.Tests;

/// <summary>One PostgreSQL and one Kafka container for the whole test run.</summary>
public sealed class Containers : IAsyncLifetime
{
    public PostgreSqlContainer Postgres { get; } = new PostgreSqlBuilder("postgres:17-alpine").Build();

    public KafkaContainer Kafka { get; } = new KafkaBuilder("apache/kafka:4.1.1").Build();

    public async ValueTask InitializeAsync() => await Task.WhenAll(Postgres.StartAsync(), Kafka.StartAsync());

    public async ValueTask DisposeAsync()
    {
        await Postgres.DisposeAsync();
        await Kafka.DisposeAsync();
    }

    /// <summary>A fresh database (own schema) per test, so tests never see each other's rows.</summary>
    public async Task<Func<TestDb>> NewDatabaseAsync()
    {
        var schema = $"t{Guid.NewGuid():N}";
        var options = new DbContextOptionsBuilder<TestDb>().UseNpgsql(Postgres.GetConnectionString()).Options;
        TestDb Create() => new(options, schema);
        await using var db = Create();
        await db.Database.ExecuteSqlRawAsync($"CREATE SCHEMA \"{schema}\"");
        await db.Database.ExecuteSqlRawAsync(db.Database.GenerateCreateScript());
        return Create;
    }
}

public sealed class TestDb(DbContextOptions<TestDb> options, string schema) : DbContext(options)
{
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema(schema);
        modelBuilder.AddOutbox();
        modelBuilder.AddInbox();
        modelBuilder.Entity<Note>().ToTable("notes");
    }

    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder) =>
        optionsBuilder.ReplaceService<Microsoft.EntityFrameworkCore.Infrastructure.IModelCacheKeyFactory, SchemaCacheKey>();

    public string Schema => schema;

    private sealed class SchemaCacheKey : Microsoft.EntityFrameworkCore.Infrastructure.IModelCacheKeyFactory
    {
        public object Create(DbContext context, bool designTime) => (((TestDb)context).Schema, designTime);
    }
}

/// <summary>Business data a test handler writes, to prove it commits together with the inbox row.</summary>
public sealed class Note
{
    public Guid Id { get; set; }

    public string Text { get; set; } = string.Empty;
}

/// <summary>Publisher that records messages and can be told to fail.</summary>
public sealed class RecordingPublisher : IMessagePublisher
{
    public ConcurrentQueue<OutgoingMessage> Published { get; } = new();

    public Func<OutgoingMessage, bool> FailWhen { get; set; } = _ => false;

    public Func<OutgoingMessage, bool> RefuseWhen { get; set; } = _ => false;

    public TimeSpan Delay { get; set; }

    public async Task PublishAsync(OutgoingMessage message, CancellationToken cancellationToken)
    {
        if (Delay > TimeSpan.Zero)
        {
            await Task.Delay(Delay, cancellationToken);
        }

        if (FailWhen(message))
        {
            throw new InvalidOperationException("broker unavailable");
        }

        if (RefuseWhen(message))
        {
            throw new MessageRefusedException("too large");
        }

        Published.Enqueue(message);
    }
}
