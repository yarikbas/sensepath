using Microsoft.EntityFrameworkCore;
using SensePath.Messaging;
using SensePath.Support.Domain;

namespace SensePath.Support.Infrastructure.Persistence;

public sealed class SupportDb(DbContextOptions<SupportDb> options) : DbContext(options)
{
    public DbSet<Ticket> Tickets => Set<Ticket>();

    public DbSet<TicketMessage> Messages => Set<TicketMessage>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);
        modelBuilder.AddInbox();

        modelBuilder.Entity<Ticket>(t =>
        {
            t.ToTable("tickets");
            t.HasKey(x => x.Id);
            t.Property(x => x.Id).ValueGeneratedNever();
            t.Property(x => x.OwnerName).HasMaxLength(Ticket.MaxNameLength);
            t.Property(x => x.Subject).HasMaxLength(Ticket.MaxSubjectLength);
            t.Property(x => x.Status).HasConversion<string>().HasMaxLength(20);
            t.HasIndex(x => new { x.OwnerId, x.UpdatedAt });
            t.HasIndex(x => new { x.Status, x.UpdatedAt });
            t.HasMany(x => x.Messages).WithOne().HasForeignKey(m => m.TicketId).OnDelete(DeleteBehavior.Cascade);
            t.Navigation(x => x.Messages).HasField("_messages").UsePropertyAccessMode(PropertyAccessMode.Field);
        });

        modelBuilder.Entity<TicketMessage>(m =>
        {
            m.ToTable("ticket_messages");
            m.HasKey(x => x.Id);
            m.Property(x => x.Id).ValueGeneratedNever();
            m.Property(x => x.AuthorName).HasMaxLength(Ticket.MaxNameLength);
            m.Property(x => x.Text).HasMaxLength(Ticket.MaxTextLength);
            m.HasIndex(x => new { x.TicketId, x.SentAt });
        });
    }
}
