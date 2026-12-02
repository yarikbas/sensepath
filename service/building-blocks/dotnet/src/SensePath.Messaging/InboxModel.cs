using Microsoft.EntityFrameworkCore;

namespace SensePath.Messaging;

public static class InboxModel
{
    /// <summary>Adds the <c>inbox_messages</c> table to a service's own database.</summary>
    public static ModelBuilder AddInbox(this ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);
        modelBuilder.Entity<InboxMessage>(message =>
        {
            message.ToTable("inbox_messages");
            message.HasKey(m => new { m.Consumer, m.EventId });
            message.Property(m => m.Consumer).HasMaxLength(200);
            message.Property(m => m.EventId).HasMaxLength(100);
            message.Property(m => m.EventType).HasMaxLength(200).IsRequired();
        });
        return modelBuilder;
    }
}
