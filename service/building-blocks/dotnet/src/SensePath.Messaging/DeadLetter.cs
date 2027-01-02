using Microsoft.EntityFrameworkCore;
using SensePath.Contracts.Common.V1;

namespace SensePath.Messaging;

public enum DeadLetterStage
{
    /// <summary>The broker refused the event for good.</summary>
    Sending,

    /// <summary>This service could not handle the event.</summary>
    Handling,
}

/// <summary>
/// An event that can never succeed, set aside so the events behind it get their turn. The bytes are kept,
/// so it can be sent again once the cause is fixed.
/// </summary>
public sealed class DeadLetter
{
    public const int MaxErrorLength = 2000;

    public Guid Id { get; init; }

    public DeadLetterStage Stage { get; init; }

    public required string Topic { get; init; }

    public required string Key { get; init; }

    /// <summary>Empty when the bytes are not an event at all.</summary>
    public required string EventType { get; init; }

    public required byte[] Payload { get; init; }

    public required string Error { get; init; }

    public DateTimeOffset FailedAt { get; init; }

    internal static DeadLetter Create(DeadLetterStage stage, string topic, string? key, byte[] payload, Exception exception, DateTimeOffset now) => new()
    {
        Id = Guid.CreateVersion7(now),
        Stage = stage,
        Topic = topic,
        Key = key ?? string.Empty,
        EventType = TypeOf(payload),
        Payload = payload,
        Error = Shorten(exception.ToString()),
        FailedAt = now,
    };

    /// <summary>Never half an emoji: the database refuses such a text, and the event would be tried for ever.</summary>
    internal static string Shorten(string error) =>
        error.Length > MaxErrorLength ? error[..(char.IsHighSurrogate(error[MaxErrorLength - 1]) ? MaxErrorLength - 1 : MaxErrorLength)] : error;

    private static string TypeOf(byte[] payload)
    {
        try
        {
            return EventEnvelope.Parser.ParseFrom(payload).EventType;
        }
        catch (Google.Protobuf.InvalidProtocolBufferException)
        {
            return string.Empty;
        }
    }
}

/// <summary>For the admin report of a service: somebody has to look at what was set aside before it is deleted.</summary>
public static class DeadLetters
{
    /// <summary>What the counter is called in the report.</summary>
    public const string Counter = "failedEvents";

    public static Task<int> DeadLettersAsync(this DbContext db, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(db);
        return db.Set<DeadLetter>().CountAsync(cancellationToken);
    }
}

internal static class DeadLetterModel
{
    /// <summary>Part of both the outbox and the inbox, so a service that has both adds it once.</summary>
    internal static void AddDeadLetters(this ModelBuilder modelBuilder) =>
        modelBuilder.Entity<DeadLetter>(letter =>
        {
            letter.ToTable("dead_letters");
            letter.HasKey(l => l.Id);
            letter.Property(l => l.Stage).HasConversion<string>().HasMaxLength(20);
            letter.Property(l => l.Topic).HasMaxLength(200).IsRequired();
            letter.Property(l => l.Key).HasMaxLength(200).IsRequired();
            letter.Property(l => l.EventType).HasMaxLength(200).IsRequired();
            letter.Property(l => l.Payload).IsRequired();
            letter.Property(l => l.Error).HasMaxLength(DeadLetter.MaxErrorLength).IsRequired();
        });
}
