using Microsoft.EntityFrameworkCore;

namespace SensePath.Messaging;

public static class OutboxModel
{
    /// <summary>Adds the <c>outbox_messages</c> and <c>dead_letters</c> tables to a service's own database.</summary>
    public static ModelBuilder AddOutbox(this ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);
        modelBuilder.Entity<OutboxMessage>(message =>
        {
            message.ToTable("outbox_messages");
            message.HasKey(m => m.Id);
            message.Property(m => m.Topic).HasMaxLength(200).IsRequired();
            message.Property(m => m.Key).HasMaxLength(200).IsRequired();
            message.Property(m => m.Payload).IsRequired();
            message.Property(m => m.LastError).HasMaxLength(2000);
            // The relay only reads unpublished rows, oldest first.
            message.HasIndex(m => m.OccurredAt).HasFilter("\"PublishedAt\" IS NULL");
        });
        modelBuilder.AddDeadLetters();
        return modelBuilder;
    }
}
